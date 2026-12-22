// Passwords for people added in Settings → Users and access. Only a salted hash is stored. Server only.
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

const hash = (password: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(password, salt, 32, (e, k) => (e ? no(e) : ok(k))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await hash(password, salt)).toString("hex")}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [salt, want] = stored.split(":").map((x) => Buffer.from(x ?? "", "hex"));
  if (!salt?.length || want?.length !== 32) return false;
  return timingSafeEqual(await hash(password, salt), want);
}

/** No letters that look alike (0/O, 1/l/I), since it gets read out or typed from a message. */
const LETTERS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const newPassword = () => Array.from({ length: 16 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
