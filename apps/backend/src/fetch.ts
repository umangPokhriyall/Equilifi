import { Connection, PublicKey } from "@solana/web3.js";

const RPC = "https://mainnet.helius-rpc.com/?api-key=cbcecf84-74b6-451b-a49b-924613561fe8";

// Helper to check if an address has a Marginfi account
async function hasMarginfiAccount(wallet: PublicKey, connection: Connection): Promise<boolean> {
    try {
        const MARGINFI_PROGRAM_ID = new PublicKey("MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA");

        // Try different seed patterns
        const seedPatterns = [
            [Buffer.from("marginfi_account"), wallet.toBuffer()],
            [Buffer.from("marginfi_group"), wallet.toBuffer()],
        ];

        for (const seeds of seedPatterns) {
            try {
                const [pda] = PublicKey.findProgramAddressSync(seeds, MARGINFI_PROGRAM_ID);
                const account = await connection.getAccountInfo(pda);
                if (account) {
                    console.log(`    ✓ Found Marginfi account: ${pda.toBase58()}`);
                    return true;
                }
            } catch (e) {
                continue;
            }
        }
        return false;
    } catch (e) {
        return false;
    }
}

// Helper to check if an address has a Drift account
async function hasDriftAccount(wallet: PublicKey, connection: Connection): Promise<boolean> {
    try {
        const DRIFT_PROGRAM_ID = new PublicKey("dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH");

        // Drift user account PDA: ["user", userAccountId, authority]
        // Try user account 0
        const [pda] = PublicKey.findProgramAddressSync(
            [Buffer.from("user"), Buffer.from([0, 0]), wallet.toBuffer()],
            DRIFT_PROGRAM_ID
        );

        const account = await connection.getAccountInfo(pda);
        if (account) {
            console.log(`    ✓ Found Drift account: ${pda.toBase58()}`);
            return true;
        }
        return false;
    } catch (e) {
        return false;
    }
}

// Helper to check if an address has Orca positions
async function hasOrcaPositions(wallet: PublicKey, connection: Connection): Promise<boolean> {
    try {
        const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
        const ORCA_WHIRLPOOL_PROGRAM_ID = new PublicKey("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc");

        const tokenAccounts = await connection.getTokenAccountsByOwner(wallet, {
            programId: TOKEN_PROGRAM_ID,
        });

        for (const { account } of tokenAccounts.value) {
            const data = account.data;
            const amount = data.readBigUInt64LE(64);
            const decimals = data[44];

            // Position NFTs: amount=1, decimals=0
            if (amount === 1n && decimals === 0) {
                console.log(`    ✓ Found potential Orca position NFT`);
                return true;
            }
        }
        return false;
    } catch (e) {
        return false;
    }
}

async function findActiveUsersForProtocol(programAddress: string, name: string, limit: number = 50) {
    const connection = new Connection(RPC, "confirmed");
    const programId = new PublicKey(programAddress);

    console.log(`\n${"=".repeat(70)}`);
    console.log(`🔍 Finding ACTIVE users for ${name}...`);
    console.log(`${"=".repeat(70)}`);

    try {
        const signatures = await connection.getSignaturesForAddress(programId, { limit });
        console.log(`Found ${signatures.length} recent transactions, analyzing...`);

        const users = new Set<string>();
        const activeUsers: string[] = [];

        for (let i = 0; i < signatures.length && activeUsers.length < 5; i++) {
            try {
                const tx = await connection.getTransaction(signatures[i].signature, {
                    maxSupportedTransactionVersion: 0,
                });

                if (tx?.transaction?.message) {
                    const feePayer = tx.transaction.message.staticAccountKeys?.[0];
                    if (feePayer && !users.has(feePayer.toBase58())) {
                        users.add(feePayer.toBase58());

                        console.log(`\n  Checking ${feePayer.toBase58().substring(0, 8)}...`);

                        // Check if user has actual accounts/positions
                        let hasAccount = false;

                        if (name.toLowerCase() === "marginfi") {
                            hasAccount = await hasMarginfiAccount(feePayer, connection);
                        } else if (name.toLowerCase() === "drift") {
                            hasAccount = await hasDriftAccount(feePayer, connection);
                        } else if (name.toLowerCase() === "orca") {
                            hasAccount = await hasOrcaPositions(feePayer, connection);
                        } else {
                            // For other protocols, just add
                            hasAccount = true;
                        }

                        if (hasAccount) {
                            activeUsers.push(feePayer.toBase58());
                            console.log(`    ✅ Active user found!`);
                        } else {
                            console.log(`    ⊘ No active account`);
                        }
                    }
                }

                // Small delay to avoid rate limiting
                if (i % 5 === 0 && i > 0) {
                    await new Promise(r => setTimeout(r, 500));
                }
            } catch (e) {
                console.log(`  Error checking transaction ${i + 1}`);
            }
        }

        return activeUsers;
    } catch (error) {
        console.error(`Error:`, error);
        return [];
    }
}

async function main() {
    console.log("=".repeat(70));
    console.log("🚀 Finding Users with ACTIVE Positions/Accounts");
    console.log("=".repeat(70));

    const protocols = [
        { name: "Drift", address: "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH" },
        { name: "Marginfi", address: "MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA" },
        { name: "Orca", address: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc" },
    ];

    const results: Record<string, string[]> = {};

    for (const protocol of protocols) {
        results[protocol.name.toLowerCase()] = await findActiveUsersForProtocol(
            protocol.address,
            protocol.name,
            100 // Check more transactions
        );
    }

    console.log("\n" + "=".repeat(70));
    console.log("📋 ACTIVE USERS - Addresses with Real Accounts/Positions");
    console.log("=".repeat(70));

    for (const [protocol, addresses] of Object.entries(results)) {
        console.log(`\n${protocol.toUpperCase()}:`);
        if (addresses.length > 0) {
            addresses.forEach((addr, i) => {
                console.log(`  ${i + 1}. ${addr}`);
            });
        } else {
            console.log("  ⚠️  No active users found - try creating your own account");
        }
    }

    // Test commands
    console.log("\n" + "=".repeat(70));
    console.log("🧪 Test Commands:");
    console.log("=".repeat(70));

    for (const [protocol, addresses] of Object.entries(results)) {
        if (addresses.length > 0) {
            console.log(`\n# Test ${protocol}:`);
            console.log(`curl http://localhost:3000/v1/user/${addresses[0]}/portfolio`);
        }
    }

    console.log("\n");
}

main().catch(console.error);