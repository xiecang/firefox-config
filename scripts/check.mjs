#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");

function walkFiles(dir, predicate = () => true) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      results.push(...walkFiles(full, predicate));
    } else if (predicate(full, entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

export function stripJsComments(source) {
  let out = "";
  let i = 0;
  let state = "code"; // code | line | block | single | double | template
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === "code") {
      if (ch === "/" && next === "/") {
        state = "line";
        out += "  ";
        i += 2;
      } else if (ch === "/" && next === "*") {
        state = "block";
        out += "  ";
        i += 2;
      } else if (ch === "'") {
        state = "single";
        out += ch;
        i += 1;
      } else if (ch === '"') {
        state = "double";
        out += ch;
        i += 1;
      } else if (ch === "`") {
        state = "template";
        out += ch;
        i += 1;
      } else {
        out += ch;
        i += 1;
      }
    } else if (state === "line") {
      if (ch === "\n") {
        state = "code";
        out += "\n";
      } else {
        out += " ";
      }
      i += 1;
    } else if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        out += "  ";
        i += 2;
      } else {
        out += ch === "\n" ? "\n" : " ";
        i += 1;
      }
    } else if (state === "single" || state === "double" || state === "template") {
      const quote = state === "single" ? "'" : state === "double" ? '"' : "`";
      if (ch === "\\" && i + 1 < source.length) {
        out += ch + next;
        i += 2;
      } else {
        if (ch === quote) state = "code";
        out += ch;
        i += 1;
      }
    }
  }
  return out;
}

export function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, match =>
    match.replace(/[^\n]/g, " ")
  );
}

export function checkUserJs(rootDir = REPO_ROOT) {
  const issues = [];
  const filePath = path.join(rootDir, "user.js");
  if (!fs.existsSync(filePath)) {
    issues.push({ severity: "error", file: "user.js", line: 0, message: "Missing user.js" });
    return issues;
  }
  const raw = fs.readFileSync(filePath, "utf8");
  const clean = stripJsComments(raw);
  const lines = clean.split("\n");
  const seen = new Map();

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 1;
    const trimmed = lines[idx].trim();
    if (!trimmed) continue;

    if (/^(pref|sticky_pref|lockPref|defaultPref)\s*\(/.test(trimmed)) {
      issues.push({
        severity: "error",
        file: "user.js",
        line: lineNo,
        message: `Forbidden non-user_pref call in user.js: ${trimmed.slice(0, 60)}`
      });
      continue;
    }

    const match = trimmed.match(/^user_pref\(\s*"([^"]+)"\s*,\s*(.+?)\s*\)\s*;$/);
    if (!match) {
      issues.push({
        severity: "error",
        file: "user.js",
        line: lineNo,
        message: `Malformed user.js statement: ${trimmed.slice(0, 80)}`
      });
      continue;
    }

    const [, key, value] = match;
    if (key === "toolkit.legacyUserProfileCustomizations.stylesheet") {
      issues.push({
        severity: "error",
        file: "user.js",
        line: lineNo,
        message: "Typo: missing trailing 's' in toolkit.legacyUserProfileCustomizations.stylesheets"
      });
    }
    if (key === "security.sandbox.content.level" && Number(value) === 0) {
      issues.push({
        severity: "error",
        file: "user.js",
        line: lineNo,
        message: "Dangerous preference: disabling Firefox content sandbox (security.sandbox.content.level = 0)"
      });
    }
    if (key === "security.mixed_content.block_active_content" && value === "false") {
      issues.push({
        severity: "error",
        file: "user.js",
        line: lineNo,
        message: "Dangerous preference: disabling active mixed-content blocking"
      });
    }

    if (key !== "_user.js.parrot") {
      if (seen.has(key)) {
        const prev = seen.get(key);
        const kind = prev.value === value ? "Duplicate" : "Conflicting";
        issues.push({
          severity: "error",
          file: "user.js",
          line: lineNo,
          message: `${kind} pref "${key}" (previously set at line ${prev.line} to ${prev.value}, now ${value})`
        });
      } else {
        seen.set(key, { line: lineNo, value });
      }
    }
  }
  return issues;
}

const JS_COMPAT_RULES = [
  {
    id: "cu-import",
    pattern: /\b(?:Cu|Components\.utils)\.import\s*\(/,
    message: "Cu.import was removed in Firefox 136; use ChromeUtils.importESModule"
  },
  {
    id: "inline-event-attr",
    pattern: /\.setAttribute\s*\(\s*["']on[a-z]+["']/i,
    message: "Inline XUL event attributes (setAttribute('on...')) are blocked by CSP since Firefox 135; use addEventListener"
  },
  {
    id: "show-alert-notification",
    pattern: /\.showAlertNotification\s*\(/,
    message: "nsIAlertsService.showAlertNotification was removed in Firefox 147; use showAlert or UC_API.Notifications"
  },
  {
    id: "csp-new-function",
    pattern: /\bnew\s+Function\s*\(/,
    message: "new Function() is blocked by CSP since Firefox 139"
  },
  {
    id: "csp-eval",
    pattern: /(?:^|[^.\w$])eval\s*\(/,
    message: "eval() is blocked by CSP since Firefox 139"
  },
  {
    id: "data-subscript",
    pattern: /loadSubScript(?:WithOptions)?\s*\(\s*["'`]data:/,
    message: "loadSubScript with data: URI is restricted since Firefox 153.2+"
  },
  {
    id: "owner-global",
    pattern: /\.ownerGlobal\b/,
    allowLine: line => /\brelevantGlobal\b|\bdocumentGlobal\b/.test(line),
    message: "ownerGlobal was renamed to relevantGlobal in Firefox 152; use (node.relevantGlobal || node.ownerGlobal)"
  },
  {
    id: "sidebar-ui-legacy",
    pattern: /\bSidebarUI\./,
    allowLine: line => /\bSidebarController\b/.test(line),
    message: "SidebarUI was superseded by SidebarController; use (window.SidebarController || window.SidebarUI)"
  },
  {
    id: "urlbar-legacy-module",
    pattern: /["']resource:\/\/\/modules\/Urlbar(?:Prefs|Utils)\.sys\.mjs["']/,
    allowLine: line => /moz-src:\/\/\/browser\/components\/urlbar\//.test(line),
    message: "Urlbar internal module paths changed in Firefox 153; include moz-src fallback"
  }
];

export function checkScripts(rootDir = REPO_ROOT) {
  const issues = [];
  const jsDir = path.join(rootDir, "chrome", "JS");
  const utilsDir = path.join(rootDir, "chrome", "utils");
  const files = [
    ...walkFiles(jsDir, (_, name) => /\.(?:m?js)$/.test(name)),
    ...walkFiles(utilsDir, (_, name) => /\.(?:m?js)$/.test(name))
  ];

  for (const full of files) {
    const rel = path.relative(rootDir, full).replaceAll("\\", "/");
    const raw = fs.readFileSync(full, "utf8");

    // Syntax check with Node
    const syntax = spawnSync(process.execPath, ["--check", full], { encoding: "utf8" });
    if (syntax.status !== 0) {
      issues.push({
        severity: "error",
        file: rel,
        line: 0,
        message: `JS syntax error: ${(syntax.stderr || syntax.stdout || "").trim().split("\n")[0]}`
      });
    }

    // Metadata check for userChrome scripts
    if (rel.startsWith("chrome/JS/") && /\.uc\.m?js$/.test(rel)) {
      const headerMatch = raw.match(/^\/\/ ==UserScript==\s*[\n\r]+(?:.*[\n\r]+)*?\/\/ ==\/UserScript==/m);
      if (!headerMatch) {
        issues.push({
          severity: "error",
          file: rel,
          line: 1,
          message: "Missing standard // ==UserScript== ... // ==/UserScript== metadata block required by fx-autoconfig"
        });
      } else {
        const header = headerMatch[0];
        if (!/^\/\/\s*@name\s+.+/m.test(header)) {
          issues.push({ severity: "error", file: rel, line: 1, message: "Missing @name metadata" });
        }
        if (!/^\/\/\s*@compatibility\s+Firefox\s+\d+/m.test(header)) {
          issues.push({ severity: "warn", file: rel, line: 1, message: "Missing @compatibility Firefox <ver> metadata" });
        }
      }
    }

    const clean = stripJsComments(raw);
    const lines = clean.split("\n");
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      for (const rule of JS_COMPAT_RULES) {
        if (rule.pattern.test(line)) {
          if (rule.allowLine && rule.allowLine(line)) continue;
          issues.push({
            severity: "error",
            file: rel,
            line: idx + 1,
            message: `[${rule.id}] ${rule.message}`
          });
        }
      }
    }
  }
  return issues;
}

const CSS_COMPAT_RULES = [
  {
    id: "moz-bool-pref",
    pattern: /-moz-bool-pref/,
    message: "-moz-bool-pref is deprecated; use @media -moz-pref(...)"
  },
  {
    id: "removed-sidebars-svg",
    pattern: /chrome:\/\/browser\/skin\/sidebars\.svg/,
    message: "chrome://browser/skin/sidebars.svg was removed in Firefox 151"
  },
  {
    id: "sidebar-main-rename",
    pattern: /#sidebar-main\b/,
    allowLine: line => /#sidebar-container\b/.test(line),
    message: "#sidebar-main was renamed to #sidebar-container in Firefox 153"
  },
  {
    id: "urlbar-breakout-extend",
    pattern: /\[breakout-extend\]/,
    allowLine: line => /:popover-open/.test(line),
    message: "[breakout-extend] was replaced by :popover-open in Firefox 157"
  }
];

export function checkCssAndIcons(rootDir = REPO_ROOT) {
  const issues = [];
  const chromeDir = path.join(rootDir, "chrome");
  const entryFiles = [
    path.join(chromeDir, "userChrome.css"),
    path.join(chromeDir, "userContent.css")
  ];

  const activeCss = new Set();
  const referencedIcons = new Set();
  const queue = [];

  for (const entry of entryFiles) {
    if (!fs.existsSync(entry)) {
      issues.push({
        severity: "error",
        file: path.relative(rootDir, entry).replaceAll("\\", "/"),
        line: 0,
        message: "Missing CSS entry file"
      });
    } else {
      queue.push(entry);
    }
  }

  while (queue.length > 0) {
    const file = queue.shift();
    if (activeCss.has(file)) continue;
    activeCss.add(file);

    const rel = path.relative(rootDir, file).replaceAll("\\", "/");
    const clean = stripCssComments(fs.readFileSync(file, "utf8"));
    const lines = clean.split("\n");

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const lineNo = idx + 1;

      // Resolve @import targets
      const importRe = /@import\s+(?:url\(\s*["']?([^"')]+)["']?\s*\)|["']([^"']+)["'])/g;
      for (const m of line.matchAll(importRe)) {
        const target = (m[1] || m[2] || "").trim();
        if (!target || /^(?:chrome|resource|https?):/.test(target)) continue;
        const resolved = path.resolve(path.dirname(file), target);
        if (!fs.existsSync(resolved)) {
          issues.push({
            severity: "error",
            file: rel,
            line: lineNo,
            message: `Broken @import target: ${target}`
          });
        } else {
          queue.push(resolved);
        }
      }

      // Resolve relative url(...) references (skip @import and @-moz-document directives)
      if (!/^\s*@(?:import|-moz-document)\b/.test(line)) {
        const urlRe = /url\(\s*["']?([^"')]+)["']?\s*\)/g;
        for (const m of line.matchAll(urlRe)) {
          const target = m[1].trim();
          if (!target || /^(?:chrome|resource|data|https?|moz-extension|moz-icon|about|file|blob):/.test(target)) continue;
          if (target.startsWith("#")) continue;
          if (target.includes("//")) {
            issues.push({
              severity: "error",
              file: rel,
              line: lineNo,
              message: `Double slash in relative CSS url(): ${target}`
            });
          }
          const stripped = target.split(/[?#]/)[0];
          const resolved = path.resolve(path.dirname(file), stripped);
          if (!fs.existsSync(resolved)) {
            issues.push({
              severity: "error",
              file: rel,
              line: lineNo,
              message: `Missing CSS asset referenced by url(): ${target}`
            });
          } else {
            const iconsRoot = path.join(chromeDir, "icons") + path.sep;
            if (resolved.startsWith(iconsRoot)) {
              referencedIcons.add(path.relative(path.join(chromeDir, "icons"), resolved).replaceAll("\\", "/"));
            }
          }
        }
      }

      for (const rule of CSS_COMPAT_RULES) {
        if (rule.pattern.test(line)) {
          if (rule.allowLine && rule.allowLine(line)) continue;
          issues.push({
            severity: "error",
            file: rel,
            line: lineNo,
            message: `[${rule.id}] ${rule.message}`
          });
        }
      }
    }
  }

  // Also collect icon refs from JS scripts (in case scripts load icons dynamically)
  for (const jsFile of walkFiles(path.join(chromeDir, "JS"), (_, name) => /\.(?:m?js)$/.test(name))) {
    const content = fs.readFileSync(jsFile, "utf8");
    for (const m of content.matchAll(/icons\/([A-Za-z0-9._\-\u4e00-\u9fff]+\.(?:svg|png|ico))/g)) {
      referencedIcons.add(m[1]);
    }
  }

  // Check orphan CSS files
  const allCss = walkFiles(path.join(chromeDir, "css"), (_, name) => name.endsWith(".css"));
  for (const cssFile of allCss) {
    if (!activeCss.has(cssFile)) {
      issues.push({
        severity: "error",
        file: path.relative(rootDir, cssFile).replaceAll("\\", "/"),
        line: 0,
        message: "Unreferenced CSS file (not imported from userChrome.css or userContent.css)"
      });
    }
  }

  // Check orphan icons
  const iconsDir = path.join(chromeDir, "icons");
  const allIcons = walkFiles(iconsDir, () => true).map(f => path.relative(iconsDir, f).replaceAll("\\", "/"));
  const unusedIcons = allIcons.filter(icon => !referencedIcons.has(icon));
  if (unusedIcons.length > 0) {
    issues.push({
      severity: "error",
      file: "chrome/icons",
      line: 0,
      message: `${unusedIcons.length} unreferenced icon(s) in chrome/icons (e.g. ${unusedIcons.slice(0, 5).join(", ")})`
    });
  }

  return issues;
}

export function checkRepoHygiene(rootDir = REPO_ROOT) {
  const issues = [];
  const junk = walkFiles(rootDir, (_, name) => name === ".DS_Store" || name.endsWith(".bak"));
  for (const full of junk) {
    issues.push({
      severity: "error",
      file: path.relative(rootDir, full).replaceAll("\\", "/"),
      line: 0,
      message: "Unexpected junk/backup file present in repository"
    });
  }

  // Verify backticked repo paths and relative markdown image/file links in README.md and README.zh-CN.md
  for (const docName of ["README.md", "README.zh-CN.md"]) {
    const docPath = path.join(rootDir, docName);
    if (!fs.existsSync(docPath)) continue;
    const lines = fs.readFileSync(docPath, "utf8").split("\n");
    const pathRe = /`((?:chrome|program|scripts|docs|tests|extensions|images)\/[A-Za-z0-9._/-]+)`/g;
    const mdLinkRe = /!?\[[^\]]*\]\((\.\/[^)#\s]+)\)/g;
    for (let idx = 0; idx < lines.length; idx++) {
      for (const m of lines[idx].matchAll(pathRe)) {
        const candidate = m[1].replace(/\/$/, "");
        if (candidate.includes("*") || candidate.includes("<")) continue;
        if (!fs.existsSync(path.join(rootDir, candidate))) {
          issues.push({
            severity: "error",
            file: docName,
            line: idx + 1,
            message: `Broken repository path referenced in ${docName}: ${candidate}`
          });
        }
      }
      for (const m of lines[idx].matchAll(mdLinkRe)) {
        const candidate = m[1].replace(/^\.\//, "").replace(/\/$/, "");
        if (!fs.existsSync(path.join(rootDir, candidate))) {
          issues.push({
            severity: "error",
            file: docName,
            line: idx + 1,
            message: `Broken relative link referenced in ${docName}: ${m[1]}`
          });
        }
      }
    }
  }
  return issues;
}

export function runAllChecks(rootDir = REPO_ROOT) {
  return [
    ...checkUserJs(rootDir),
    ...checkScripts(rootDir),
    ...checkCssAndIcons(rootDir),
    ...checkRepoHygiene(rootDir)
  ];
}

function main() {
  const args = new Set(process.argv.slice(2));
  const asJson = args.has("--json");
  const strict = args.has("--strict");
  const issues = runAllChecks(REPO_ROOT);
  const errors = issues.filter(i => i.severity === "error");
  const warnings = issues.filter(i => i.severity === "warn");

  if (asJson) {
    console.log(JSON.stringify({ ok: errors.length === 0 && (!strict || warnings.length === 0), errors, warnings }, null, 2));
  } else {
    for (const item of issues) {
      const loc = item.line ? `${item.file}:${item.line}` : item.file;
      console.log(`[${item.severity.toUpperCase()}] ${loc} - ${item.message}`);
    }
    console.log(`\nSummary: ${errors.length} error(s), ${warnings.length} warning(s)`);
  }

  if (errors.length > 0 || (strict && warnings.length > 0)) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
