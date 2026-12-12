import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { syntheticPdf } from '../fixtures/documents/synthetic';
import {installNativeSafety} from '../fixtures/native-safety';

test('native study-material import extracts and previews approved PDF text locally, then survives restart', async () => {
  test.setTimeout(90000);
  const scratch = join(process.cwd(), '.test-tmp'); await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(join(scratch, 'document-desktop-'));
  const text = 'Double distance: one quarter force.';
  const formula = 'F = G m1 m2 / r^2.';
  const pdf = join(directory, 'gravity.pdf'); await writeFile(pdf, syntheticPdf([formula, text, ''], false, [1]));
  const executablePath = process.env.LIVING_CANVAS_PACKAGED_EXE;
  const launch = async () => {
    const instance=await electron.launch({executablePath,args:executablePath?[]:[join(process.cwd(),'apps/desktop/out/main/app.js')],env:{...process.env,LIVING_CANVAS_USER_DATA:join(directory,'profile')}});
    // Exercise production approval with synthetic provider responses; every real network request is blocked.
    await installNativeSafety(instance);
    return instance;
  };
  let app: ElectronApplication | undefined;
  const diagnostics: string[] = [];
  try {
    app = await launch(); app.on('window', window => { window.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') diagnostics.push(message.text()); }); window.on('pageerror', error => diagnostics.push(error.message)); }); let page = await app.firstWindow();
    await expect(page.getByRole('button', { name: 'DoodleClass home' })).toBeVisible();
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, pdf);
    const imported = await page.evaluate(() => (window as any).livingCanvas.importStudyMaterial({ jobId: 'e2e-import' }));
    expect(imported).toHaveLength(1);
    expect(imported[0], JSON.stringify({ imported, diagnostics })).toMatchObject({ status: 'partial', coverage: 2 / 3 });
    const ref = { documentId: imported[0].id, extractionVersion: imported[0].extractionVersion, sectionId: imported[0].pages[1].sectionIds[0], page: 2, start: 0, end: text.length };
    const excerpt = await page.evaluate(ref => (window as any).livingCanvas.getSourceExcerpt(ref), ref);
    expect(excerpt.text).toBe(text);
    const preview = await page.evaluate(ref => (window as any).livingCanvas.getSourcePreview(ref), ref);
    expect(preview).toMatchObject({documentId:imported[0].id,page:2,text,warnings:expect.arrayContaining([expect.stringMatching(/embedded images.*not.*reviewed/i)])});
    expect(preview.dataUrl).toBeUndefined();expect(preview.assetId).toBeUndefined();
    const formulaRef = { ...ref, sectionId: imported[0].pages[0].sectionIds[0], page: 1, end: formula.length };
    expect((await page.evaluate(ref => (window as any).livingCanvas.getSourceExcerpt(ref), formulaRef)).text).toBe(formula);
    // Text approval cannot authorize the illustrated source page. Raster parser
    // inspection remains internal and is covered by document-import.test.ts.
    const formulaPreview=await page.evaluate(ref=>(window as any).livingCanvas.getSourcePreview(ref),formulaRef);
    expect(formulaPreview).toMatchObject({page:1,text:formula});
    expect(formulaPreview.dataUrl).toBeUndefined();expect(formulaPreview.assetId).toBeUndefined();
    expect(await page.evaluate(() => ({ require: typeof (globalThis as any).require, process: typeof (globalThis as any).process }))).toEqual({ require: 'undefined', process: 'undefined' });
    await app.close(); app = await launch(); page = await app.firstWindow();
    await expect(page.getByRole('button', { name: 'DoodleClass home' })).toBeVisible();
    expect((await page.evaluate(() => (window as any).livingCanvas.getDocuments()))[0].id).toBe(imported[0].id);
    expect((await page.evaluate(ref => (window as any).livingCanvas.getSourceExcerpt(ref), ref)).text).toBe(text);
    const reopenedPreview = await page.evaluate(ref => (window as any).livingCanvas.getSourcePreview(ref), ref);
    expect(reopenedPreview).toMatchObject({page:2,text,warnings:expect.arrayContaining([expect.stringMatching(/embedded images.*not.*reviewed/i)])});
    expect(reopenedPreview.dataUrl).toBeUndefined();expect(reopenedPreview.assetId).toBeUndefined();
  } finally { await app?.close().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});
