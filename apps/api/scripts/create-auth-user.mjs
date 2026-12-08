import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { hashPassword } from "../src/lib/auth-password.mjs";

async function loadLocalEnv() {
  for (const filename of [".env.local", ".env"]) {
    let contents;
    try {
      contents = await readFile(
        new URL(`../../../${filename}`, import.meta.url),
        "utf8",
      );
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || match[1].startsWith("#")) continue;
      let value = match[2];
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] ??= value;
    }
  }
}

function promptHidden(label) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    throw new Error("Run this command in an interactive terminal to enter a password safely.");
  }

  process.stdout.write(label);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = "";
    const onData = (chunk) => {
      for (const character of chunk.toString()) {
        if (character === "\u0003") {
          process.stdin.off("data", onData);
          process.stdin.setRawMode(false);
          reject(new Error("Password entry cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          process.stdin.off("data", onData);
          process.stdin.setRawMode(false);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else if (character >= " ") {
          value += character;
        }
      }
    };
    process.stdin.on("data", onData);
  });
}

await loadLocalEnv();
if (!process.env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL in .env or the process environment.");
}

const email = (await import("node:readline/promises")).createInterface({
  input: process.stdin,
  output: process.stdout,
});
let address;
try {
  address = (await email.question("Account email: ")).trim().toLowerCase();
} finally {
  email.close();
}

if (
  address.length > 254 ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)
) {
  throw new Error("Enter a valid email address.");
}

const password = await promptHidden("Password (at least 12 characters): ");
if (password.length < 12 || password.length > 256) {
  throw new Error("Password must be between 12 and 256 characters.");
}
const confirmation = await promptHidden("Confirm password: ");
if (password !== confirmation) {
  throw new Error("Passwords do not match.");
}

// --admin makes the account an owner (superadmin): unlimited use and every admin tab
// (which also need two-step sign-in turned on in Settings).
const admin = process.argv.includes("--admin");

const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query(
    `INSERT INTO auth_users (email, password_hash, email_verified_at, role)
     VALUES ($1, $2, now(), CASE WHEN $3::boolean THEN 'superadmin' ELSE 'user' END)
     ON CONFLICT (email) DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       email_verified_at = COALESCE(auth_users.email_verified_at, now()),
       is_active = true,
       role = CASE WHEN $3::boolean THEN 'superadmin' ELSE auth_users.role END`,
    [address, await hashPassword(password), admin],
  );
  console.log(`Created or reset the sign-in account for ${address}${admin ? " as the owner (superadmin)" : ""}.`);
} catch (error) {
  if (error.code === "23505") {
    throw new Error("An account with that email already exists.");
  }
  throw error;
} finally {
  await client.end();
}
