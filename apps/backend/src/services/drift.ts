import { DriftClient, Wallet, type MarginCategory } from "@drift-labs/sdk";
import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import BN from "bn.js";

export async function fetchDriftSummary(walletPubkey: PublicKey, connection: Connection) {
    console.log("➡️ [Drift] Fetching for wallet:", walletPubkey.toBase58());

    try {
        const dummyWallet = new Wallet(Keypair.generate());

        const driftClient = new DriftClient({
            connection,
            wallet: dummyWallet,
            env: "mainnet-beta",
        });

        await driftClient.subscribe();
        console.log("[Drift] Client subscribed.");

        const subAccountId = 0;

        try {
            await driftClient.addUser(subAccountId, walletPubkey);
            console.log("[Drift] User added successfully.");
        } catch (e) {
            console.warn("[Drift] Could not add user (no account on Drift):", e);
            await driftClient.unsubscribe();
            return {
                protocol: "Drift",
                totalCollateralUsd: 0,
                marginRequirementUsd: 0,
            };
        }

        const user = driftClient.getUser(subAccountId, walletPubkey);
        if (!user) {
            console.warn(`[Drift] No user found for ${walletPubkey.toBase58()}`);
            await driftClient.unsubscribe();
            return {
                protocol: "Drift",
                totalCollateralUsd: 0,
                marginRequirementUsd: 0,
            };
        }

        // ✅ Check if the user account is initialized before SDK tries to fetch it
        let userAccount;
        try {
            userAccount = user.getUserAccount();
        } catch {
            console.warn(`[Drift] getUserAccount() failed, likely uninitialized user`);
            await driftClient.unsubscribe();
            return {
                protocol: "Drift",
                totalCollateralUsd: 0,
                marginRequirementUsd: 0,
            };
        }

        if (!userAccount) {
            console.warn(`[Drift] No user account data found for ${walletPubkey.toBase58()}`);
            await driftClient.unsubscribe();
            return {
                protocol: "Drift",
                totalCollateralUsd: 0,
                marginRequirementUsd: 0,
            };
        }

        // ✅ Safe numeric conversions
        const totalCollateral: BN = user.getTotalCollateral();
        const marginRequirement: BN = user.getMarginRequirement("Initial" as MarginCategory);

        const totalCollateralUsd = totalCollateral.div(new BN(1e6)).toNumber();
        const marginRequirementUsd = marginRequirement.div(new BN(1e6)).toNumber();

        console.log(
            `[Drift] ✅ Collateral=${totalCollateralUsd} USD | Requirement=${marginRequirementUsd} USD`
        );

        await driftClient.unsubscribe();

        return {
            protocol: "Drift",
            totalCollateralUsd,
            marginRequirementUsd,
        };
    } catch (err) {
        console.error("❌ Error fetching Drift summary:", err);
        return {
            protocol: "Drift",
            totalCollateralUsd: 0,
            marginRequirementUsd: 0,
        };
    }
}
