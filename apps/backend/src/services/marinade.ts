// services/marinade.ts (Your working version)
// ============================================
import { Connection, PublicKey } from "@solana/web3.js";
import { Marinade, MarinadeConfig } from "@marinade.finance/marinade-ts-sdk";

export type LSDPosition = {
    protocol: "Marinade";
    token: string;
    amount: number;
    valueUsd: number;
};

const MSOL_MINT = new PublicKey("mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So");

export async function fetchMarinadeValue(
    wallet: PublicKey,
    connection: Connection,
    solUsdPrice: number = 200
): Promise<LSDPosition> {
    console.log(`➡️ [Marinade] Fetching for wallet: ${wallet.toBase58()}`);

    try {
        const config = new MarinadeConfig({ connection });
        const marinade = new Marinade(config);

        console.log("[Marinade] Fetching state...");
        const state = await marinade.getMarinadeState();

        let msolPriceInSol = 1;
        const raw = (state as any).mSolPrice ?? (state as any).msolExchangeRate ?? (state as any).msolPrice ?? 1;

        if (typeof raw === "object" && raw.toNumber) {
            msolPriceInSol = raw.toNumber();
        } else if (typeof raw === "number") {
            msolPriceInSol = raw;
        } else if (typeof raw === "string") {
            msolPriceInSol = Number(raw);
        }

        console.log(`[Marinade] mSOL price in SOL: ${msolPriceInSol}`);

        console.log("[Marinade] Fetching token accounts...");
        let tokenAccounts = [];
        try {
            const result = await connection.getParsedTokenAccountsByOwner(wallet, { mint: MSOL_MINT });
            tokenAccounts = result.value;
            console.log(`[Marinade] Found ${tokenAccounts.length} mSOL token accounts`);
        } catch (e: any) {
            console.warn("[Marinade] Error getting token accounts:", e.message);
            return { protocol: "Marinade", token: "mSOL", amount: 0, valueUsd: 0 };
        }

        if (!tokenAccounts.length) {
            console.log("[Marinade] No mSOL accounts found, returning 0s");
            return { protocol: "Marinade", token: "mSOL", amount: 0, valueUsd: 0 };
        }

        const firstAcc = tokenAccounts[0];
        const uiAmount = firstAcc?.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0;
        const decimals = firstAcc?.account?.data?.parsed?.info?.tokenAmount?.decimals ?? 9;

        console.log(`[Marinade] Token balance (raw UI): ${uiAmount}, decimals: ${decimals}`);

        const valueSol = uiAmount * msolPriceInSol;
        const valueUsd = valueSol * solUsdPrice;

        console.log(`[Marinade] Value in SOL: ${valueSol}, in USD: ${valueUsd}`);

        return { protocol: "Marinade", token: "mSOL", amount: uiAmount, valueUsd };
    } catch (e: any) {
        console.warn("[Marinade] Unhandled error:", e.message);
        return { protocol: "Marinade", token: "mSOL", amount: 0, valueUsd: 0 };
    }
}