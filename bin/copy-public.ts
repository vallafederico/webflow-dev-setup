import { cp, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Merge `public/` into `dist/` root so files are served at `/…` (not `/public/…`). */
export async function copyPublicToDist(
  root = process.cwd(),
  distRoot = join(process.cwd(), "dist")
): Promise<void> {
  const publicDir = join(root, "public");
  if (!existsSync(publicDir)) return;

  console.log("\n📁 Copying public assets to dist root...");
  const entries = await readdir(publicDir, { withFileTypes: true });
  for (const entry of entries) {
    await cp(join(publicDir, entry.name), join(distRoot, entry.name), {
      recursive: true,
    });
  }
  console.log("✅ Public assets copied successfully!");
}
