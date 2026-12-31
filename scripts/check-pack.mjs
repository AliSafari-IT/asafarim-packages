/**
 * Packs every package and checks what a user would get: the licence files, no source of tests, nothing that belongs to
 * one particular app or to private infrastructure, and imports that work in an empty project.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const problems = [];

// Domains, app names, private packages, and things that look like credentials.
const FORBIDDEN = [
  /asafarim\.(com|be|site|cloud|test)\b/i,
  /\b(testora|vionto|resumatch|edumatch|timelineai|tasksai|appbuilder|rffm|igs-pharma)\b/i,
  /asafarim-(docs|os|platform)\b/i,
  /@asafarim\/(?!access-control|app-auth|app-dock)/,
  /\b\d{1,3}(\.\d{1,3}){3}\b(?<!127\.0\.0\.1)(?<!0\.0\.0\.0)/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(sk|pk|ghp|npm)_[A-Za-z0-9]{16,}/,
];
/** Entry points that run in a browser may not reach server code. */
const BROWSER = {
  "access-control": ["index", "react"],
  "app-auth": ["react", "pages"],
  "app-dock": ["index", "arrange"],
};

const work = mkdtempSync(join(tmpdir(), "check-pack-"));
try {
  const tarballs = {};
  const entries = [];
  for (const dir of readdirSync(join(root, "packages"))) {
    const cwd = join(root, "packages", dir);
    const manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
    if (manifest.license !== "Apache-2.0") problems.push(`${dir}: license is ${manifest.license}`);
    if (readFileSync(join(cwd, "LICENSE"), "utf8") !== readFileSync(join(root, "LICENSE"), "utf8"))
      problems.push(`${dir}: LICENSE differs from the one of the repository`);

    const out = join(work, dir);
    run("mkdir", ["-p", out]);
    run("pnpm", ["pack", "--pack-destination", out], cwd);
    const tarball = join(out, readdirSync(out)[0]);
    tarballs[manifest.name] = `file:${tarball}`;
    run("tar", ["-xzf", tarball, "-C", out]);
    const packed = join(out, "package");
    const files = readdirSync(packed, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name).slice(packed.length + 1));

    for (const name of ["LICENSE", "NOTICE", "README.md", "CHANGELOG.md", "package.json"])
      if (!files.includes(name)) problems.push(`${dir}: ${name} is missing`);
    for (const file of files) {
      if (!/^(dist\/.*\.(js|d\.ts|css)|LICENSE|NOTICE|README\.md|CHANGELOG\.md|package\.json)$/.test(file))
        problems.push(`${dir}: unexpected file ${file}`);
      const text = readFileSync(join(packed, file), "utf8");
      for (const pattern of FORBIDDEN) {
        // The link to this repository is fine.
        const hit = text.replaceAll("asafarim-packages", "").match(pattern);
        if (hit) problems.push(`${dir}/${file}: contains "${hit[0]}"`);
      }
    }
    for (const entry of BROWSER[dir] ?? []) {
      const seen = new Set();
      const visit = (file) => {
        if (seen.has(file)) return;
        seen.add(file);
        const text = readFileSync(join(packed, "dist", file), "utf8");
        for (const [, from] of text.matchAll(/(?:from|import)\s*\(?["']([^"']+)["']/g)) {
          if (from.startsWith("./")) visit(from.slice(2));
          else if (!/^(react|react\/jsx-runtime|@simplewebauthn\/browser)$/.test(from))
            problems.push(`${dir}: the browser entry "${entry}" reaches "${from}"`);
        }
      };
      visit(`${entry}.js`);
      for (const file of seen)
        if (/^(server|guard|admin|postgres|store|stores|crypto|smtp|migrations)\.js$/.test(file))
          problems.push(`${dir}: the browser entry "${entry}" contains ${file}`);
    }
    for (const entry of Object.keys(manifest.exports)) entries.push(join(manifest.name, entry));
  }

  const app = join(work, "app");
  run("mkdir", [app]);
  const versions = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).devDependencies;
  const dependencies = { ...tarballs, react: versions.react, "react-dom": versions["react-dom"], next: versions.next };
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({ name: "app", private: true, type: "module", dependencies }),
  );
  run("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error"], app);
  // `next/headers` only resolves inside a Next.js build, and a style sheet only in a bundler.
  const importable = entries.filter((e) => e !== "@asafarim/app-auth/next" && !e.endsWith(".css"));
  writeFileSync(
    join(app, "index.mjs"),
    importable
      .map((e) => `if (!Object.keys(await import("${e}")).length) throw new Error("${e} is empty");`)
      .join("\n"),
  );
  run("node", ["index.mjs"], app);
  console.log(`installed and imported: ${importable.join(", ")}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("packed files are clean");
