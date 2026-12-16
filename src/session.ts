import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import lockfile from "proper-lockfile";
import { z } from "zod";

const StoredSession = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  expiresAt: z.number(),
});
export type Session = z.infer<typeof StoredSession>;
type Credentials = { portal: string; login: string; password: string };
const SALT_SIZE = 16;
const IV_SIZE = 12;
const TAG_SIZE = 16;
const KEY_SIZE = 32;
const ALGORITHM = "aes-256-gcm";

export async function profileSession(
  credentials: Credentials,
  rejectedToken: string | undefined,
  renew: (refreshToken?: string) => Promise<Session>,
): Promise<Session> {
  const home = process.env.HERMES_HOME;
  if (!home) {
    throw new Error("Missing Hermes profile directory");
  }
  const path = join(home, ".env.megaplan-session");
  const release = await lockfile.lock(path, { realpath: false, retries: { retries: 65, minTimeout: 200, maxTimeout: 1000 } });
  try {
    const stored = await loadSession(path, credentials);
    if (stored && stored.expiresAt > Date.now() && stored.accessToken !== rejectedToken) {
      return stored;
    }
    const next = await renew(stored?.refreshToken);
    await replaceSession(path, encrypt(credentials, next));
    return next;
  } finally {
    await release();
  }
}

function sessionKey({ portal, login, password }: Credentials, salt: Buffer): Buffer {
  return scryptSync(JSON.stringify([portal, login, password]), salt, KEY_SIZE);
}

function encrypt(credentials: Credentials, session: Session): Buffer {
  const salt = randomBytes(SALT_SIZE);
  const iv = randomBytes(IV_SIZE);
  const cipher = createCipheriv(ALGORITHM, sessionKey(credentials, salt), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
  return Buffer.concat([salt, iv, cipher.getAuthTag(), ciphertext]);
}

async function loadSession(path: string, credentials: Credentials): Promise<Session | undefined> {
  const bytes = await readFile(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  });
  const tagStart = SALT_SIZE + IV_SIZE;
  const payloadStart = tagStart + TAG_SIZE;
  if (!bytes || bytes.length <= payloadStart) {
    return undefined;
  }
  const key = sessionKey(credentials, bytes.subarray(0, SALT_SIZE));
  const decipher = createDecipheriv(ALGORITHM, key, bytes.subarray(SALT_SIZE, tagStart));
  decipher.setAuthTag(bytes.subarray(tagStart, payloadStart));
  const plaintext = decipher.update(bytes.subarray(payloadStart));
  try {
    decipher.final();
  } catch (error) {
    // A changed login, password or portal invalidates the previous session.
    if (error instanceof Error && error.message.includes("authenticate data")) {
      return undefined;
    }
    throw error;
  }
  return StoredSession.parse(JSON.parse(plaintext.toString()));
}

async function replaceSession(path: string, encrypted: Buffer): Promise<void> {
  const temporary = `${path}.${randomBytes(12).toString("hex")}`;
  const file = await open(temporary, "wx", 0o600);
  try {
    try {
      await file.writeFile(encrypted);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
