import { PublicKey } from "@solana/web3.js";
import {
    setWhirlpoolsConfig,
    fetchPositionsForOwner,
    fetchConcentratedLiquidityPool,
    type PositionData,
} from "@orca-so/whirlpools";
import { createSolanaRpc, mainnet, address } from "@solana/kit";

/**
 * Fetch USD prices from Jupiter Price API V3
 */
async function fetchTokenPrices(mintAddresses: string[]): Promise<Record<string, number>> {
    try {
        const ids = mintAddresses.join(",");
        const url = `https://price.jup.ag/v6/price?ids=${ids}`;
        const res = await fetch(url);
        const data = (await res.json()) as {
            data: Record<string, { price: number }>;
        };

        const prices: Record<string, number> = {};
        for (const [mint, info] of Object.entries(data.data)) {
            prices[mint] = info.price;
        }
        return prices;
    } catch (err) {
        console.error("[Jupiter] Error fetching prices:", err);
        return {};
    }
}

/**
 * Fetch Orca Whirlpool positions for a wallet and enrich with USD pricing
 */
export async function fetchOrcaPositions(wallet: PublicKey, rpcUrl: string) {
    try {
        console.log(`[Orca] Fetching positions for wallet: ${wallet.toBase58()}`);

        await setWhirlpoolsConfig("solanaMainnet");
        const rpc = createSolanaRpc(mainnet(rpcUrl));
        const ownerAddress = address(wallet.toBase58());

        // Fetch all positions (individual + bundles)
        const positions = await fetchPositionsForOwner(rpc, ownerAddress);

        if (!positions.length) {
            console.log("[Orca] No Whirlpool positions found");
            return [];
        }

        // Flatten bundles into individual positions
        const allPositions = positions.flatMap((pos) =>
            pos.isPositionBundle ? pos.positions : [pos]
        );

        // Filter active positions (liquidity > 0)
        const activePositions = allPositions.filter(
            (p) => Number(p.data.liquidity) > 0
        );

        // Collect all unique token mints
        const tokenMints = new Set<string>();
        for (const pos of activePositions) {
            tokenMints.add(pos.data.tokenMintA.toString());
            tokenMints.add(pos.data.tokenMintB.toString());
        }

        const prices = await fetchTokenPrices(Array.from(tokenMints));

        // Enrich each position with pool data and USD value
        const enriched = [];
        for (const pos of activePositions) {
            const tokenAMint = pos.data.tokenMintA;
            const tokenBMint = pos.data.tokenMintB;
            const tickSpacing = 64; // default common spacing

            const poolInfo = await fetchConcentratedLiquidityPool(
                rpc,
                tokenAMint,
                tokenBMint,
                tickSpacing
            );

            if (!poolInfo.initialized) continue;

            const tokenAPrice = prices[tokenAMint.toString()] || 0;
            const tokenBPrice = prices[tokenBMint.toString()] || 0;

            const liquidity = Number(pos.data.liquidity);
            const liquidityUsd = liquidity * ((tokenAPrice + tokenBPrice) / 2) * 1e-9;

            enriched.push({
                poolAddress: poolInfo.address.toString(),
                tokenAMint: tokenAMint.toString(),
                tokenBMint: tokenBMint.toString(),
                tokenAPrice,
                tokenBPrice,
                liquidity,
                liquidityUsd,
            });
        }

        console.log(`[Orca] Found ${enriched.length} active positions`);
        return enriched;
    } catch (err) {
        console.error("[Orca] Error fetching positions:", err);
        return [];
    }
}
