/**
 * healthEngine.ts
 * Computes protocol-level and global health factors.
 */

export interface ProtocolHealth {
    protocol: string;
    collateralUsd: number;
    debtUsd: number;
    healthFactor: number | null;
    status: "healthy" | "warning" | "at_risk" | "no_debt";
}

export interface GlobalHealth {
    totalCollateralUsd: number;
    totalDebtUsd: number;
    ghf: number | null;
    status: "healthy" | "warning" | "at_risk" | "no_debt";
}

export interface PortfolioHealth {
    protocols: Record<string, ProtocolHealth>;
    global: GlobalHealth;
}

export function calculatePortfolioHealth(results: Record<string, any>): PortfolioHealth {
    const protocols: Record<string, ProtocolHealth> = {};
    let totalCollateral = 0;
    let totalDebt = 0;

    // --- Drift ---
    if (results.drift?.ok && results.drift.data) {
        const { totalCollateralUsd, marginRequirementUsd } = results.drift.data;
        const hf = marginRequirementUsd > 0 ? totalCollateralUsd / marginRequirementUsd : null;
        const status = deriveStatus(hf);
        protocols.drift = { protocol: "Drift", collateralUsd: totalCollateralUsd, debtUsd: marginRequirementUsd, healthFactor: hf, status };
        totalCollateral += totalCollateralUsd;
        totalDebt += marginRequirementUsd;
    } else protocols.drift = emptyProtocol("Drift");

    // --- Marginfi ---
    if (results.marginfi?.ok && results.marginfi.data) {
        const { totalDepositedUsd, totalBorrowedUsd } = results.marginfi.data;
        const hf = totalBorrowedUsd > 0 ? totalDepositedUsd / totalBorrowedUsd : null;
        const status = deriveStatus(hf);
        protocols.marginfi = { protocol: "Marginfi", collateralUsd: totalDepositedUsd, debtUsd: totalBorrowedUsd, healthFactor: hf, status };
        totalCollateral += totalDepositedUsd;
        totalDebt += totalBorrowedUsd;
    } else protocols.marginfi = emptyProtocol("Marginfi");

    // --- Marinade ---
    if (results.marinade?.ok && results.marinade.data) {
        const value = results.marinade.data.valueUsd || 0;
        const adjusted = value * 0.98; // peg deviation risk
        protocols.marinade = { protocol: "Marinade", collateralUsd: adjusted, debtUsd: 0, healthFactor: null, status: "no_debt" };
        totalCollateral += adjusted;
    } else protocols.marinade = emptyProtocol("Marinade");

    // --- Orca LPs ---
    if (results.orca?.ok && Array.isArray(results.orca.data)) {
        const totalLpUsd = results.orca.data.reduce((sum: number, p: any) => sum + (p.liquidityUsd || 0), 0);
        const adjusted = totalLpUsd * 0.95; // 5% IL buffer
        protocols.orca = { protocol: "Orca", collateralUsd: adjusted, debtUsd: 0, healthFactor: null, status: "no_debt" };
        totalCollateral += adjusted;
    } else protocols.orca = emptyProtocol("Orca");

    // --- Global Health ---
    const ghf = totalDebt > 0 ? totalCollateral / totalDebt : null;
    const globalStatus = deriveStatus(ghf);
    const global: GlobalHealth = {
        totalCollateralUsd: round2(totalCollateral),
        totalDebtUsd: round2(totalDebt),
        ghf: ghf ? round2(ghf) : null,
        status: globalStatus,
    };

    return { protocols, global };
}

// Helpers
function deriveStatus(hf: number | null): ProtocolHealth["status"] {
    if (hf === null) return "no_debt";
    if (hf > 1.5) return "healthy";
    if (hf > 1.2) return "warning";
    return "at_risk";
}

function emptyProtocol(name: string): ProtocolHealth {
    return { protocol: name, collateralUsd: 0, debtUsd: 0, healthFactor: null, status: "no_debt" };
}

function round2(v: number) {
    return Math.round(v * 100) / 100;
}
