import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { isEntrypoint } from '../lib/is-main.js';
import { DATA_PROBES, monitorMarkdown, runProductionMonitor } from '../lib/production-monitor.js';

async function main(): Promise<void> {
  // Sin dirección por defecto: vigilaría la web de otro y daría por sana la propia.
  const baseUrl = process.env.MONITOR_BASE_URL ?? process.env.E2E_BASE_URL;
  if (!baseUrl) throw new Error('Falta MONITOR_BASE_URL con la dirección de la web que hay que vigilar.');
  const report = await runProductionMonitor({
    baseUrl,
    // Sin `--datos` mira si la web funciona; con él, si lo que enseña está al día.
    probes: process.argv.includes('--datos') ? DATA_PROBES : undefined,
  });
  const outputPath = resolve(process.env.MONITOR_OUTPUT ?? 'artifacts/production-monitor.json');
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });

  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, monitorMarkdown(report));
  }
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (isEntrypoint(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
