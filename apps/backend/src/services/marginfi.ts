import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import {
    MarginfiClient,
    MarginfiAccountWrapper,
    getConfig,
    AccountType,
    Bank,
} from "@mrgnlabs/marginfi-client-v2";
import type { Wallet } from "@mrgnlabs/mrgn-common";

/**
 * Fetch USD prices from Jupiter Price API V3
 */
async function fetchTokenPrices(mintAddresses: string[]): Promise<Record<string, number>> {
    try {
        const ids = mintAddresses.join(",");
        const res = await fetch(`https://lite-api.jup.ag/price/v3?ids=${ids}`);
        const data = (await res.json()) as Record<
            string,
            { usdPrice: number; blockId: number; decimals: number }
        >;

        const prices: Record<string, number> = {};
        for (const [mint, info] of Object.entries(data)) {
            prices[mint] = info.usdPrice;
        }

        return prices;
    } catch (err) {
        console.error("[Jupiter] Error fetching prices:", err);
        return {};
    }
}

/**
 * Fetch Marginfi account balances and enrich with USD value
 */
export async function fetchMarginfiData(wallet: PublicKey, rpcUrl: string) {
    console.log(`➡️ [Marginfi] Fetching for wallet: ${wallet.toBase58()}`);

    try {
        const connection = new Connection(rpcUrl, "confirmed");
        const config = getConfig("production");

        // ✅ Dummy wallet (for read-only access)
        const dummyWallet: Wallet = {
            payer: Keypair.generate(),
            publicKey: Keypair.generate().publicKey,
            signTransaction: async (tx) => tx,
            signAllTransactions: async (txs) => txs,
        };

        // ✅ Correct args for MarginfiClient.fetch
        const client = await MarginfiClient.fetch(config, dummyWallet, connection);

        // 🔹 1. Fetch user’s Marginfi accounts
        const userAccounts = await client.getMarginfiAccountsForAuthority(wallet);

        if (userAccounts.length === 0) {
            console.log("[Marginfi] No accounts found for wallet.");
            return [];
        }

        const marginfiAccount = userAccounts[0]!; // safe assertion
        const accountData = await MarginfiAccountWrapper.fetch(marginfiAccount.address, client);

        // 🔹 2. Fetch all banks under the Marginfi program
        const bankPubKeys = await client.getAllProgramAccountAddresses(AccountType.Bank);
        const banks: Bank[] = [];

        for (const pubkey of bankPubKeys) {
            const info = await connection.getAccountInfo(pubkey);
            if (info) {
                const bank = Bank.fromBuffer(
                    pubkey,
                    info.data,
                    client.program.idl,
                    client.pythFeedIdMapping
                );
                banks.push(bank);
            }
        }

        // 🔹 3. Extract token mints
        const tokenMints = banks.map((b) => b.mint.toString());
        const prices = await fetchTokenPrices(tokenMints);

        // 🔹 4. Compute deposits, borrows, and total USD values
        const balances = [];
        const activeBalances = accountData.activeBalances; // ✅ no ()

        for (const bal of activeBalances) {
            const mint = bal.bank.mint.toString();
            const price = prices[mint] || 0;
            const deposited = Number(bal.assetShares) / 1e9; // adjust decimals
            const borrowed = Number(bal.liabilityShares) / 1e9;

            balances.push({
                mint,
                symbol: bal.bank.name,
                deposited,
                borrowed,
                depositedUsd: deposited * price,
                borrowedUsd: borrowed * price,
            });
        }

        // 🔹 5. Aggregate totals
        const totalDepositedUsd = balances.reduce((sum, b) => sum + b.depositedUsd, 0);
        const totalBorrowedUsd = balances.reduce((sum, b) => sum + b.borrowedUsd, 0);
        const healthFactor = accountData.healthFactor?.toNumber() || 0; // ✅ getter property

        console.log(
            `[Marginfi] ✅ Deposits=${totalDepositedUsd.toFixed(2)} USD | Borrows=${totalBorrowedUsd.toFixed(
                2
            )} USD | HF=${healthFactor}`
        );

        return {
            wallet: wallet.toBase58(),
            totalDepositedUsd,
            totalBorrowedUsd,
            healthFactor,
            balances,
        };
    } catch (err) {
        console.error("[Marginfi] Error fetching client:", err);
        return null;
    }
}
