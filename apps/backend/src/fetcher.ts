import { Connection, PublicKey } from "@solana/web3.js";

const RPC = "https://mainnet.helius-rpc.com/?api-key=cbcecf84-74b6-451b-a49b-924613561fe8";

// Program IDs
const PROGRAMS = {
    drift: "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH",
    marginfi: "MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA",
    orca: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
    marinade: "MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD",
};

async function findUsersForProgram(programAddress: string, name: string): Promise<string[]> {
    const connection = new Connection(RPC, "confirmed");
    const programId = new PublicKey(programAddress);

    console.log(`\n🔍 Finding users for ${name}...`);

    try {
        const signatures = await connection.getSignaturesForAddress(programId, { limit: 20 });
        console.log(`   Found ${signatures.length} recent transactions`);

        const users = new Set<string>();

        for (let i = 0; i < Math.min(10, signatures.length); i++) {
            try {
                const tx = await connection.getTransaction(signatures[i].signature, {
                    maxSupportedTransactionVersion: 0,
                });

                if (tx?.transaction?.message) {
                    const feePayer = tx.transaction.message.staticAccountKeys?.[0];
                    if (feePayer) {
                        const addr = feePayer.toBase58();
                        if (addr !== programAddress) {
                            users.add(addr);
                        }
                    }
                }

                if (users.size >= 3) break;

                // Small delay to avoid rate limiting
                await new Promise(r => setTimeout(r, 200));
            } catch (e) {
                console.log(`   Error parsing tx ${i + 1}`);
            }
        }

        const userList = Array.from(users);
        console.log(`   ✅ Found ${userList.length} unique users`);
        return userList;
    } catch (error) {
        console.error(`   ❌ Error:`, error);
        return [];
    }
}

async function main() {
    console.log("=".repeat(70));
    console.log("🚀 Finding Active Addresses for Each Protocol");
    console.log("=".repeat(70));

    const results: Record<string, string[]> = {};

    for (const [name, address] of Object.entries(PROGRAMS)) {
        results[name] = await findUsersForProgram(address, name.toUpperCase());
    }

    console.log("\n" + "=".repeat(70));
    console.log("📋 RESULTS - Test Addresses by Protocol");
    console.log("=".repeat(70));

    for (const [protocol, addresses] of Object.entries(results)) {
        console.log(`\n${protocol.toUpperCase()}:`);
        if (addresses.length > 0) {
            addresses.forEach((addr, i) => {
                console.log(`  ${i + 1}. ${addr}`);
            });
        } else {
            console.log("  ⚠️  No addresses found - use known addresses below");
        }
    }

    // Known working addresses as backup
    console.log("\n" + "=".repeat(70));
    console.log("💡 KNOWN ACTIVE ADDRESSES (Backup)");
    console.log("=".repeat(70));

    const KNOWN = {
        marinade: "BksAPFMW4ACeUGg5yE8mHriACBXnAPxa8rkZqhEAJteo",
        drift: "7YNwWVLVvhLKXk6DgR2KQztGVnmFCHQbCYAU3qZ4Z4YN",
        marginfi: "8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj",
        orca: "HJPjoWUrhoZzkNfRpHuieeFk9WcZWjwy6PBjZ81ngndJ",
    };

    for (const [protocol, address] of Object.entries(KNOWN)) {
        console.log(`\n${protocol.toUpperCase()}: ${address}`);
    }

    // Test command
    const firstAddress = results.marinade?.[0] || KNOWN.marinade;
    console.log("\n" + "=".repeat(70));
    console.log("🧪 Test Command:");
    console.log("=".repeat(70));
    console.log(`\ncurl http://localhost:3000/v1/user/${firstAddress}/portfolio`);
    console.log("\n");
}

main().catch(console.error);