// Controlled conversion of legacy binary .doc files to .docx using an
// installed LibreOffice. The original .doc is still stored unchanged; the
// converted .docx is kept as a derived SourceDocument for parsing and preview.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type LegacyDocConversion =
  | { ok: true; bytes: Uint8Array; converter: string }
  | { ok: false; issue: string };

const configuredTimeout = Number(process.env.M1_DOC_CONVERT_TIMEOUT_MS);
const CONVERT_TIMEOUT_MS =
  Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 120_000;

function sofficeCandidates() {
  if (process.platform === "win32") {
    return [
      "C:\\Program Files\\LibreOffice\\program\\soffice.com",
      "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
      "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.com",
      "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
    ];
  }
  if (process.platform === "darwin") {
    return ["/Applications/LibreOffice.app/Contents/MacOS/soffice"];
  }
  return ["/usr/bin/soffice", "/usr/local/bin/soffice", "/snap/bin/libreoffice"];
}

export function findSofficePath() {
  const configured = process.env.M1_SOFFICE_PATH?.trim() || process.env.SOFFICE_PATH?.trim();
  if (configured) return configured;
  for (const candidate of sofficeCandidates()) {
    if (existsSync(candidate)) return candidate;
  }
  // Let PATH resolution make the final attempt on systems where LibreOffice is
  // installed under a different prefix.
  return "soffice";
}

function runConversion(command: string, args: string[]) {
  return new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
    stderr: string;
    timedOut: boolean;
    spawnError?: string;
  }>((resolve) => {
    let timedOut = false;
    let stderr = "";
    let settled = false;
    const child = execFile(
      command,
      args,
      { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: CONVERT_TIMEOUT_MS },
      (error, _stdout, errorStderr) => {
        if (settled) return;
        settled = true;
        stderr = String(errorStderr ?? "");
        const execError = error as
          | (NodeJS.ErrnoException & { killed?: boolean; signal?: NodeJS.Signals | null })
          | null;
        if (execError && execError.code === "ENOENT") {
          resolve({ code: null, signal: null, stderr, timedOut, spawnError: "ENOENT" });
          return;
        }
        if (execError?.killed) timedOut = true;
        const code = execError
          ? typeof execError.code === "number"
            ? execError.code
            : null
          : 0;
        resolve({
          code,
          signal: execError?.signal ?? null,
          stderr,
          timedOut,
        });
      },
    );
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      resolve({
        code: null,
        signal: null,
        stderr,
        timedOut,
        spawnError: (error as NodeJS.ErrnoException).code ?? error.message,
      });
    });
  });
}

export function convertDocToDocx(bytes:Uint8Array){return convertOffice(bytes,false);}
export function renderWordLayout(bytes:Uint8Array){return convertOffice(bytes,true);}
async function convertOffice(bytes: Uint8Array, layout:boolean): Promise<LegacyDocConversion> {
  const soffice = findSofficePath();
  const directory = await mkdtemp(path.join(tmpdir(), "haccp-doc-"));
  try {
    const input = path.join(directory, layout ? "input.docx" : "input.doc");
    const profile = path.join(directory, "lo-profile");
    await mkdir(profile, { recursive: true });
    await writeFile(input, bytes);
    const profileUrl = pathToFileURL(profile).href;
    const args = [
      "--headless",
      "--norestore",
      "--nolockcheck",
      "--nodefault",
      `-env:UserInstallation=${profileUrl}`,
      "--convert-to",
      layout ? "pdf:writer_pdf_Export" : "docx",
      "--outdir",
      directory,
      input,
    ];
    const result = await runConversion(soffice, args);
    if (result.spawnError) {
      return {
        ok: false,
        issue: "未找到可用的 LibreOffice，无法自动转换旧版 DOC；请安装 LibreOffice，或用 M1_SOFFICE_PATH 指定路径，或上传转换件/人工定位",
      };
    }
    if (result.timedOut) {
      return { ok: false, issue: "旧版 DOC 自动转换超时，请上传转换件或人工定位" };
    }
    const output = path.join(directory, layout ? "input.pdf" : "input.docx");
    if (result.code !== 0 || !existsSync(output)) {
      const detail = result.code === null ? "未正常退出" : `退出码 ${result.code}`;
      return {
        ok: false,
        issue: `旧版 DOC 自动转换失败（LibreOffice ${detail}），请上传转换件或人工定位`,
      };
    }
    const converted = await readFile(output);
    if (!converted.byteLength) {
      return { ok: false, issue: "旧版 DOC 自动转换未生成有效 DOCX，请上传转换件或人工定位" };
    }
    return {
      ok: true,
      bytes: new Uint8Array(converted),
      converter: "libreoffice",
    };
  } catch {
    return { ok: false, issue: "旧版 DOC 自动转换过程异常，请上传转换件或人工定位" };
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
