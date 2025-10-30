// services/decisionEngine.ts

import type { PortfolioHealth, ProtocolHealth, GlobalHealth } from "./healthEngine";

interface SourcePlan {
    source: string;
    token?: string;
    amountUsd: number;
    swapRoute?: string;
    expectedSlippagePct?: number;
}

interface ProtocolDecision {
    action: string;
    reason: string;
    requiredAmountUsd?: number;
    targetHealthFactor?: number;
    sourcePlan?: SourcePlan[];
    expectedAfterAction?: {
        healthFactor: number | null;
        globalHealthFactor?: number | null;
    };
    estimatedCosts?: {
        swapFeeUsd?: number;
        impermanentLossUsd?: number;
    };
}

interface DecisionOutput {
    globalAction: string;
    perProtocol: Record<string, ProtocolDecision>;
    actions: any[];
    expectedAfterAction: {
        ghf: number | null;
        status: string;
    };
    thresholds: Record<string, number>;
}

/**
 * Decision Engine v2:
 * Produces structured per-protocol actions, repayment plans, and swap hints.
 */
export function runDecisionEngine(health: PortfolioHealth): DecisionOutput {
    const protocolWarnThreshold = 1.5;
    const protocolAutoThreshold = 1.2;
    const globalWarnThreshold = 1.5;
    const globalAutoThreshold = 1.2;

    const decisions: Record<string, ProtocolDecision> = {};
    const actions: any[] = [];
    let globalAction = "none";

    // --- Per-protocol logic ---
    for (const [name, proto] of Object.entries(health.protocols)) {
        const hf = proto.healthFactor;

        // Skip protocols with no debt (like Orca, Marinade)
        if (hf === null) {
            decisions[name] = { action: "none", reason: "no_debt_or_idle" };
            continue;
        }

        if (hf <= protocolAutoThreshold) {
            // CRITICAL: build auto repay plan
            const plan = buildRepayPlan(proto, hf, 1.3);
            decisions[name] = plan.decision;
            actions.push(...plan.actions);
        } else if (hf <= protocolWarnThreshold) {
            // WARNING: suggest partial repay
            const plan = buildRepayPlan(proto, hf, 1.4, true);
            decisions[name] = plan.decision;
            actions.push(...plan.actions);
        } else {
            decisions[name] = { action: "none", reason: "healthy", expectedAfterAction: { healthFactor: hf } };
        }
    }

    // --- Global logic ---
    const ghf = health.global.ghf;
    if (ghf === null) globalAction = "none";
    else if (ghf <= globalAutoThreshold) globalAction = "auto_withdraw_all";
    else if (ghf <= globalWarnThreshold) globalAction = "warn_global";
    else globalAction = "none";

    const expectedGlobalHF = simulateGlobalImprovement(health.global, globalAction);

    return {
        globalAction,
        perProtocol: decisions,
        actions,
        expectedAfterAction: {
            ghf: expectedGlobalHF,
            status: deriveStatus(expectedGlobalHF),
        },
        thresholds: {
            protocolWarnThreshold,
            protocolAutoThreshold,
            globalWarnThreshold,
            globalAutoThreshold,
        },
    };
}

/**
 * Builds a repayment + source plan for a protocol.
 */
function buildRepayPlan(proto: ProtocolHealth, currentHF: number, targetHF: number, isSuggestion = false) {
    const requiredAmountUsd = computeRepayAmount(proto, currentHF, targetHF);
    const sourcePlan: SourcePlan[] = [
        { source: "marinade", token: "mSOL", amountUsd: Math.round(requiredAmountUsd * 0.85), swapRoute: "mSOL->USDC", expectedSlippagePct: 0.6 },
        { source: "idle_usdc", amountUsd: Math.round(requiredAmountUsd * 0.15) },
    ];

    const decision: ProtocolDecision = {
        action: isSuggestion ? "suggest_repay" : "auto_repay",
        reason: isSuggestion ? "medium_risk" : "critical_risk",
        requiredAmountUsd: Math.round(requiredAmountUsd),
        targetHealthFactor: targetHF,
        sourcePlan,
        expectedAfterAction: { healthFactor: targetHF },
        estimatedCosts: { swapFeeUsd: 1.5, impermanentLossUsd: 0 },
    };

    const actions = [
        { type: "swap", from: "mSOL", to: "USDC", amountUsd: Math.round(requiredAmountUsd * 0.85) },
        { type: "repay", protocol: proto.protocol, token: "USDC", amountUsd: Math.round(requiredAmountUsd) },
    ];

    return { decision, actions };
}

/**
 * Compute how much needs to be repaid (USD) to reach a target HF.
 */
function computeRepayAmount(proto: ProtocolHealth, currentHF: number, targetHF: number): number {
    if (proto.debtUsd <= 0) return 0;
    // Rearrange HF formula: targetHF = collateral / (debt - repay)
    // repay = debt - collateral / targetHF
    const repay = proto.debtUsd - proto.collateralUsd / targetHF;
    return repay > 0 ? repay : 0;
}

/**
 * Estimate improved global health.
 */
function simulateGlobalImprovement(global: GlobalHealth, action: string): number | null {
    if (!global.ghf || global.totalDebtUsd <= 0) return global.ghf;

    let newCollateral = global.totalCollateralUsd;
    let newDebt = global.totalDebtUsd;

    switch (action) {
        case "auto_withdraw_all":
            newCollateral *= 1.2;
            newDebt *= 0.9;
            break;
        case "warn_global":
            newCollateral *= 1.1;
            newDebt *= 0.95;
            break;
        default:
            return global.ghf;
    }

    const newHF = newCollateral / newDebt;
    return Math.round(newHF * 100) / 100;
}

function deriveStatus(hf: number | null): string {
    if (hf === null) return "no_debt";
    if (hf > 1.5) return "healthy";
    if (hf > 1.2) return "warning";
    return "at_risk";
}
