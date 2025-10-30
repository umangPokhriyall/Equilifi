import express from "express";
import { PublicKey, Connection } from "@solana/web3.js";
import { fetchOrcaPositions } from "../services/orca";
import { fetchDriftSummary } from "../services/drift";
import { fetchMarinadeValue } from "../services/marinade";
import { fetchMarginfiData } from "../services/marginfi";
import { calculatePortfolioHealth } from "../services/healthEngine";
import { runDecisionEngine } from "../services/decisionEngine";

const router = express.Router();
const RPC_ENDPOINT =
    "https://mainnet.helius-rpc.com/?api-key=cbcecf84-74b6-451b-a49b-924613561fe8";

// Utility: timeout wrapper
async function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    defaultValue: T
): Promise<T> {
    return Promise.race([
        promise,
        new Promise<T>((_, reject) =>
            setTimeout(() => reject(new Error("Timeout")), timeoutMs)
        ),
    ]).catch(() => defaultValue);
}

/* =====================================================
   🧠 MOCK ENDPOINT FOR TESTING DEMO STATES
   Usage: /v1/mock/healthy or /v1/mock/warning or /v1/mock/at_risk
===================================================== */
router.get("/mock/:state", async (req, res) => {
    const state = req.params.state as "healthy" | "warning" | "at_risk";

    // Mocked data for each state
    const mockData: Record<string, any> = {
        healthy: {
            drift: { ok: true, data: { totalCollateralUsd: 60000, marginRequirementUsd: 20000 } },
            marginfi: { ok: true, data: { totalDepositedUsd: 40000, totalBorrowedUsd: 15000 } },
            marinade: { ok: true, data: { valueUsd: 10000 } },
            orca: { ok: true, data: [{ liquidityUsd: 5000 }] },
        },
        warning: {
            drift: { ok: true, data: { totalCollateralUsd: 10000, marginRequirementUsd: 8000 } }, // HF ~1.25
            marginfi: { ok: true, data: { totalDepositedUsd: 2000, totalBorrowedUsd: 1600 } }, // HF ~1.25
            marinade: { ok: true, data: { valueUsd: 500 } },
            orca: { ok: true, data: [{ liquidityUsd: 300 }] },
        },
        at_risk: {
            drift: { ok: true, data: { totalCollateralUsd: 8000, marginRequirementUsd: 7000 } }, // HF ~1.14
            marginfi: { ok: true, data: { totalDepositedUsd: 1000, totalBorrowedUsd: 900 } }, // HF ~1.11
            marinade: { ok: true, data: { valueUsd: 500 } },
            orca: { ok: true, data: [{ liquidityUsd: 200 }] },
        },
    };

    if (!mockData[state]) {
        return res.status(400).json({ error: "Invalid state. Use healthy, warning, or at_risk" });
    }

    // Compute health & decisions using existing engines
    const results = mockData[state];
    const health = calculatePortfolioHealth(results);
    const decision = runDecisionEngine(health);

    return res.json({
        mode: "mock",
        state,
        timestamp: new Date().toISOString(),
        summary: health.global,
        protocols: health.protocols,
        decision,
    });
});

/* =====================================================
   🔹 LIVE PORTFOLIO ENDPOINT (REAL FETCHERS)
===================================================== */
router.get("/:wallet/portfolio", async (req, res) => {
    try {
        let wallet: PublicKey;
        try {
            wallet = new PublicKey(req.params.wallet);
        } catch {
            return res.status(400).json({
                error: "Invalid wallet address",
                message: "Please provide a valid Solana wallet address",
            });
        }

        const connection = new Connection(RPC_ENDPOINT, {
            commitment: "confirmed",
            confirmTransactionInitialTimeout: 60000,
        });

        // --- RPC connection test ---
        try {
            await connection.getBalance(wallet);
        } catch {
            return res.status(503).json({
                error: "RPC connection failed",
                message: "Unable to connect to Solana RPC",
            });
        }

        // --- Define protocol fetchers ---
        const protocolFns = {
            drift: () => fetchDriftSummary(wallet, connection),
            orca: () => fetchOrcaPositions(wallet, RPC_ENDPOINT),
            marinade: () => fetchMarinadeValue(wallet, connection),
            marginfi: () => fetchMarginfiData(wallet, RPC_ENDPOINT),
        };

        const results: Record<string, any> = {};
        const protocolOrder = ["drift", "orca", "marinade", "marginfi"];

        for (const name of protocolOrder) {
            const fn = protocolFns[name];
            console.log(`🔹 Running ${name.toUpperCase()} fetcher...`);
            const start = Date.now();

            try {
                const data = await withTimeout(fn(), 30000, null);
                results[name] = { ok: true, data };
                console.log(`✅ ${name.toUpperCase()} success (${Date.now() - start}ms)`);
            } catch (err) {
                const errorMessage = err instanceof Error ? err.message : String(err);
                console.warn(`⚠️ ${name.toUpperCase()} returned an error:`, errorMessage);
                results[name] = { ok: false, error: errorMessage, data: null };
            }

            await new Promise((r) => setTimeout(r, 500));
        }

        // --- Compute portfolio health via central engine ---
        const health = calculatePortfolioHealth(results);
        const decision = runDecisionEngine(health);

        // --- Response ---
        return res.json({
            wallet: wallet.toBase58(),
            timestamp: new Date().toISOString(),
            summary: health.global,
            protocols: health.protocols,
            decision,
        });
    } catch (error) {
        console.error("❌ Error in portfolio endpoint:", error);
        return res.status(500).json({
            error: "Internal server error",
            message: error instanceof Error ? error.message : String(error),
        });
    }
});

/* =====================================================
   🩺 HEALTH CHECK ENDPOINT
===================================================== */
router.get("/health", async (req, res) => {
    try {
        const connection = new Connection(RPC_ENDPOINT, "confirmed");
        const slot = await connection.getSlot();
        res.json({
            status: "ok",
            rpc: "connected",
            slot,
            timestamp: new Date().toISOString(),
        });
    } catch (error) {
        res.status(503).json({
            status: "error",
            rpc: "disconnected",
            error: error instanceof Error ? error.message : String(error),
        });
    }
});

export default router;
