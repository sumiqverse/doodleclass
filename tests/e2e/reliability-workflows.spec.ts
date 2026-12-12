import {test,expect,_electron as electron,type ElectronApplication,type Page} from '@playwright/test';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';

const evidenceRoot=resolve('.test-tmp/repairs-2026-11-10/native');
const preferences={level:'beginner',pace:'step-by-step',depth:'extra-depth'};
const expectedVersion=JSON.parse(readFileSync(join(process.cwd(),'package.json'),'utf8')).version as string;
async function closeOwnApp(app:ElectronApplication){
 await app.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows())window.close();}).catch(()=>{});
 await app.close();
}
async function assertSettings(page:Page,directory:string){
 const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
 const runtime=dialog.getByRole('region',{name:'App and workspace'});
 await expect(runtime.getByText(`DoodleClass ${expectedVersion}`,{exact:true})).toBeVisible();
 await expect(runtime.getByText('Separate lesson library',{exact:true})).toBeVisible();
 await runtime.getByText('Lesson storage folder',{exact:true}).click();
 await expect(runtime.locator('code')).toHaveText(directory);
 await runtime.getByText('Lesson storage folder',{exact:true}).click();
 const settings=dialog.getByRole('region',{name:'Learning preferences'});
 await expect(settings.getByLabel('Starting level')).toBeEnabled();return settings;
}

test('native isolated workspace identifies its build and retains explicit learning preferences after relaunch',async()=>{
 test.setTimeout(90000);await mkdir(evidenceRoot,{recursive:true});const directory=await mkdtemp(join(evidenceRoot,'preferences-profile-'));
 const executablePath=process.env.LIVING_CANVAS_PACKAGED_EXE;
 const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),LIVING_CANVAS_USER_DATA:directory};
 for(const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','ATLAS_FIXTURE_ROOT','ATLAS_PACKAGED_OUT'])delete env[key];
 let app:ElectronApplication|undefined;
 const launch=async()=>{
  // Loading the package directory preserves product metadata; a raw JS entry reports Electron's own version.
  const instance=await electron.launch({executablePath,args:executablePath?[]:[process.cwd()],env});
  try{
   await instance.evaluate(({session})=>{
    const requests:string[]=[];(globalThis as any).__reliabilityWorkflowRequests=requests;
    const network=session.fromPartition('living-canvas-network',{cache:false});
    network.fetch=(async(input:RequestInfo|URL)=>{requests.push(String(input));throw new Error('This isolated offline workflow must not contact a provider.');}) as typeof network.fetch;
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,callback)=>{requests.push(details.url);callback({cancel:true});});
   });
   return instance;
  }catch(error){await closeOwnApp(instance).catch(()=>{});throw error;}
 };
 const noNetwork=()=>app!.evaluate(()=>(globalThis as any).__reliabilityWorkflowRequests as string[]);
 try{
  app=await launch();let page=await app.firstWindow();await page.setViewportSize({width:1280,height:720});
  await expect(page.getByRole('button',{name:'DoodleClass home'})).toBeVisible();
  expect(await app.evaluate(({app})=>({version:app.getVersion(),directory:app.getPath('userData')}))).toEqual({version:expectedVersion,directory});
  await page.getByRole('button',{name:'Open settings',exact:true}).click();let settings=await assertSettings(page,directory);
  await expect(settings.getByLabel('Starting level')).toHaveValue('auto');await expect(settings.getByLabel('Teaching pace')).toHaveValue('steady');await expect(settings.getByLabel('Explanation depth')).toHaveValue('detailed');
  await settings.getByLabel('Starting level').selectOption(preferences.level);await settings.getByLabel('Teaching pace').selectOption(preferences.pace);await settings.getByLabel('Explanation depth').selectOption(preferences.depth);
  await settings.getByRole('button',{name:'Save learning preferences',exact:true}).click();await expect(settings.getByRole('status')).toContainText('Saved for new lessons');
  await page.getByRole('dialog').evaluate(dialog=>{dialog.scrollTop=0;});await page.screenshot({path:join(evidenceRoot,'settings-preferences-1280x720.png')});
  expect(await noNetwork()).toEqual([]);await closeOwnApp(app);app=undefined;
  app=await launch();page=await app.firstWindow();await page.setViewportSize({width:1280,height:720});await expect(page.getByRole('button',{name:'DoodleClass home'})).toBeVisible();
  await page.getByRole('button',{name:'Open settings',exact:true}).click();settings=await assertSettings(page,directory);
  await expect(settings.getByLabel('Starting level')).toHaveValue(preferences.level);await expect(settings.getByLabel('Teaching pace')).toHaveValue(preferences.pace);await expect(settings.getByLabel('Explanation depth')).toHaveValue(preferences.depth);
  const runtime=await page.evaluate(async()=>((await (window as any).livingCanvas.getStatus()).runtime));
  expect(runtime).toEqual({version:expectedVersion,workspace:'separate',dataDirectory:directory});
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();await page.getByRole('button',{name:/Start learning/}).click();
  await page.getByRole('button',{name:'Set up voice input',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button',{name:'Install English voice input',exact:true})).toBeAttached();
  await page.getByRole('dialog').evaluate(dialog=>{dialog.scrollTop=0;});await page.screenshot({path:join(evidenceRoot,'settings-restored-1280x720.png')});
  const requests=await noNetwork();expect(requests).toEqual([]);
  await writeFile(join(evidenceRoot,'preferences-proof.json'),JSON.stringify({runtime,preferences,restoredAfterRelaunch:true,topicMicrophoneSetupOpened:true,providerRequests:requests},null,2));
 }finally{
  if(app)await closeOwnApp(app).catch(()=>{});
  const target=resolve(directory);
  if(target.startsWith(evidenceRoot+sep))await rm(target,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 }
});
