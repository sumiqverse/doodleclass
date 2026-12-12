import {test,expect,_electron as electron,type ElectronApplication,type Page} from '@playwright/test';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {closeNativeApp} from '../fixtures/close-native-app';
const stats=(app:ElectronApplication)=>app.evaluate(()=>(globalThis as any).__atlasFixture.stats);
const teachingState=(app:ElectronApplication)=>app.evaluate(()=>{
 const state=(globalThis as any).__atlasFixture;
 return {stats:state.stats,checkpoints:state.checkpoints,sessions:state.sessions.map((session:any)=>({id:session.id,beats:session.beats,messages:session.messages,learningProgress:session.learningProgress}))};
});
async function visibleCanvasHeight(page:Page){
 return page.locator('.canvas-stage .konvajs-content canvas').first().evaluate(canvas=>{
  const bounds=canvas.getBoundingClientRect(),body=canvas.closest('.lesson-body')!.getBoundingClientRect();
  const width=Math.min(bounds.right,body.right,innerWidth)-Math.max(bounds.left,body.left,0);
  return width>0?Math.max(0,Math.min(bounds.bottom,body.bottom,innerHeight)-Math.max(bounds.top,body.top,0)):0;
 });
}
async function bodyPosition(page:Page){
 return page.locator('.canvas-stage .konvajs-content canvas').first().evaluate(canvas=>{
  const c=canvas as HTMLCanvasElement,ctx=c.getContext('2d')!,data=ctx.getImageData(0,0,c.width,c.height).data;let x=0,y=0,n=0;
  for(let i=0;i<data.length;i+=4)if(Math.abs(data[i]-195)<4&&Math.abs(data[i+1]-233)<4&&Math.abs(data[i+2]-215)<4&&data[i+3]>250){const p=i/4;x+=p%c.width;y+=Math.floor(p/c.width);n++;}
  return {x:x/Math.max(n,1),y:y/Math.max(n,1),count:n};
 });
}
for(const reducedMotion of [false,true]){
 test(`silent animation exploration preserves genuine progress${reducedMotion?' with reduced motion':''}`,async()=>{
  test.setTimeout(60000);
  const root=resolve('.test-tmp/teaching-refinement/native-exploration');await mkdir(root,{recursive:true});const directory=await mkdtemp(join(root,'profile-'));
  const app=await electron.launch({args:[join(process.cwd(),'tests/fixtures/learning-shell.mjs')],env:{...process.env,ATLAS_FIXTURE_ROOT:directory}});
  let expectedSaved:{sessionId:string;beatId:string;snapshot?:unknown}|undefined;
  try{
   await app.evaluate(({session})=>{const state=(globalThis as any).__atlasFixture;state.motionPath=true;state.closedPath=true;session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,callback)=>callback({cancel:true}));});
   const page=await app.firstWindow();await page.setViewportSize({width:1280,height:720});await page.emulateMedia({reducedMotion:reducedMotion?'reduce':'no-preference'});
   await page.getByRole('button',{name:/Start learning/}).click();await page.getByLabel('What would you like to learn today?').fill('Explore an orbit');await page.getByRole('button',{name:'Create roadmap'}).click();await page.getByRole('button',{name:'Start Teaching'}).first().click();
   await expect.poll(async()=>(await bodyPosition(page)).count).toBeGreaterThan(20);
   await page.getByRole('button',{name:'Mute teacher voice'}).click();
   const controls=page.getByRole('group',{name:'Animation exploration'});await expect(controls).toBeVisible();
   await expect(page.getByRole('button',{name:'Resume teaching'})).toBeVisible();
   const evidence=resolve('.test-tmp/reliability-2026-11-02/native');await mkdir(evidence,{recursive:true});
   const layout=await page.evaluate(()=>{
    const rect=(selector:string)=>{const element=document.querySelector(selector);if(!element)return null;const bounds=element.getBoundingClientRect();return {x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height};};
    return {viewport:{width:innerWidth,height:innerHeight},body:rect('.lesson-body'),footer:rect('.lesson-bottom'),teachingRow:rect('.lesson-playback-row'),notes:rect('.lesson-notes'),animation:rect('.animation-controls'),question:rect('#lesson-question')};
   });
   const layoutName=reducedMotion?'reduced':'normal';
   await writeFile(join(evidence,`animation-layout-${layoutName}.json`),JSON.stringify({...layout,visibleCanvasHeight:await visibleCanvasHeight(page)},null,2));
   await page.screenshot({path:join(evidence,`animation-layout-${layoutName}-1280x720.png`)});
   await expect.poll(()=>visibleCanvasHeight(page),{message:'The compact lesson must retain at least 240px of visible canvas'}).toBeGreaterThanOrEqual(240);
   await expect(controls.getByRole('button',{name:'Replay animation'})).toBeInViewport();
   await expect(page.getByLabel('Ask your teacher a question')).toBeInViewport();
   const before=await stats(app);
   if(reducedMotion){
    await expect(controls.getByRole('checkbox',{name:'Loop animation'})).toBeDisabled();await expect(controls.getByLabel('Animation speed')).toBeDisabled();await expect(controls.getByRole('slider',{name:'Animation position'})).toHaveCount(0);
    await controls.getByRole('button',{name:'Replay animation'}).click();await expect(controls.getByText(/Reduced motion shows the endpoint/)).toBeVisible();
   }else{
    await controls.getByLabel('Animation speed').selectOption('2');await controls.getByRole('checkbox',{name:'Loop animation'}).check();
    await controls.getByRole('button',{name:'Replay animation'}).click();const origin=await bodyPosition(page);
    await expect.poll(async()=>{const next=await bodyPosition(page);return Math.hypot(next.x-origin.x,next.y-origin.y);},{timeout:10000}).toBeGreaterThan(10);
    await controls.getByRole('button',{name:'Pause animation'}).click();await page.screenshot({path:join(root,'paused-1280.png')});
    const paused=await bodyPosition(page);await page.waitForTimeout(200);const held=await bodyPosition(page);
    expect(Math.hypot(held.x-paused.x,held.y-paused.y)).toBeLessThan(1);
    const progressBeforeSeek=await teachingState(app),slider=controls.getByRole('slider',{name:'Animation position'});
    await expect(slider).toBeEnabled();await slider.press('Home');
    await expect(slider).toHaveValue('0');
    // A range's native value updates before React's frame effect and Konva's
    // batched draw. Compare painted poses, rather than the preceding paused frame.
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const startingPose=await bodyPosition(page);expect(startingPose.count).toBeGreaterThan(20);
    for(let step=0;step<5;step++)await slider.press('PageUp');
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await expect.poll(async()=>{const pose=await bodyPosition(page);return Math.hypot(pose.x-startingPose.x,pose.y-startingPose.y);}).toBeGreaterThan(10);
    await expect(controls.getByRole('button',{name:'Play animation',exact:true})).toBeVisible();
    const soughtPose=await bodyPosition(page);await page.waitForTimeout(200);const soughtHeld=await bodyPosition(page);
    expect(Math.hypot(soughtHeld.x-soughtPose.x,soughtHeld.y-soughtPose.y)).toBeLessThan(1);
    expect(await teachingState(app)).toEqual(progressBeforeSeek);
    await page.screenshot({path:join(evidence,'animation-seek-1280x720.png')});
    await page.setViewportSize({width:1920,height:1080});await expect(controls.getByRole('button',{name:'Replay animation'})).toBeVisible();await page.screenshot({path:join(root,'controls-1920.png')});
   }
   const after=await stats(app);expect(after.starts).toBe(before.starts);expect(after.complete).toBe(before.complete);expect(after.continues).toBe(before.continues);expect(after.audioRequests.length).toBe(before.audioRequests.length);
   await expect(page.getByLabel('Ask your teacher a question')).toBeVisible();await expect(page.getByRole('alert')).toHaveCount(0);
   expectedSaved=await app.evaluate(()=>{const state=(globalThis as any).__atlasFixture,current=state.sessions[0];return {sessionId:current.id,beatId:Object.keys(state.accepted).at(-1)!,snapshot:current.visualExploration};});
  }finally{
   // Closing must finish through the renderer's save acknowledgement before
   // Playwright disconnects; forced window destruction would hide a failed save.
   await closeNativeApp(app);
   try{
    if(expectedSaved){
     const persisted=JSON.parse(await readFile(join(directory,'state.json'),'utf8'));
     const snapshot=persisted.sessions.find((session:any)=>session.id===expectedSaved!.sessionId)?.visualExploration;
     expect(snapshot).toMatchObject({version:1,beatId:expectedSaved.beatId,rate:reducedMotion?1:2,loop:!reducedMotion});
     if(expectedSaved.snapshot)expect(snapshot).toEqual(expectedSaved.snapshot);
     else expect(snapshot.elapsedMs).toBeGreaterThan(0);
    }
   }finally{const target=resolve(directory);if(target.startsWith(root+sep))await rm(target,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
  }
 });
}

test('manual 2D camera gestures change actual pixels after a cue without advancing paused teaching',async()=>{
 test.setTimeout(60000);
 const root=resolve('.test-tmp/repairs-2026-11-10/native-camera');await mkdir(root,{recursive:true});const directory=await mkdtemp(join(root,'profile-'));
 const app=await electron.launch({args:[join(process.cwd(),'tests/fixtures/learning-shell.mjs')],env:{...process.env,ATLAS_FIXTURE_ROOT:directory}});
 try{
  await app.evaluate(({session})=>{const state=(globalThis as any).__atlasFixture;state.cameraCue=true;session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,callback)=>callback({cancel:true}));});
  const page=await app.firstWindow();await page.setViewportSize({width:1440,height:940});
  await page.getByRole('button',{name:/Start learning/}).click();await page.getByLabel('What would you like to learn today?').fill('Explore a cued camera');await page.getByRole('button',{name:'Create roadmap'}).click();await page.getByRole('button',{name:'Start Teaching'}).first().click();
  await expect.poll(async()=>(await bodyPosition(page)).count).toBeGreaterThan(100);
  await page.getByRole('button',{name:'Pause teaching',exact:true}).click();await expect(page.getByRole('button',{name:'Resume teaching'})).toBeVisible();
  await expect(page.locator('.zoom-value')).toHaveText('75%');
  const before=await teachingState(app),initial=await bodyPosition(page);
  await page.getByRole('button',{name:'Zoom in',exact:true}).click();await expect(page.locator('.zoom-value')).toHaveText('85%');
  await expect.poll(async()=>(await bodyPosition(page)).count).toBeGreaterThan(initial.count*1.15);
  const zoomed=await bodyPosition(page);
  const surface=page.locator('.canvas-stage .konvajs-content canvas').first(),bounds=await surface.boundingBox();expect(bounds).not.toBeNull();
  const pixelRatio=await surface.evaluate(canvas=>(canvas as HTMLCanvasElement).width/canvas.getBoundingClientRect().width);
  await page.getByRole('button',{name:'Pan canvas',exact:true}).click();
  await page.mouse.move(bounds!.x+80,bounds!.y+70);await page.mouse.down();await page.mouse.move(bounds!.x+130,bounds!.y+100,{steps:6});await page.mouse.up();
  await expect.poll(async()=>Math.abs((await bodyPosition(page)).x-zoomed.x-50*pixelRatio)).toBeLessThan(3*pixelRatio);
  const panned=await bodyPosition(page);expect(Math.abs(panned.y-zoomed.y-30*pixelRatio)).toBeLessThan(3*pixelRatio);
  const scale=.85,cameraX=panned.x/pixelRatio-620*scale,cameraY=panned.y/pixelRatio-300*scale;
  const center=await page.locator('.canvas-stage').evaluate(element=>({x:element.clientWidth/2,y:element.clientHeight/2}));
  await page.getByRole('button',{name:'Add your note',exact:true}).click();
  const noteX=Number(await page.getByLabel('Object X position').inputValue()),noteY=Number(await page.getByLabel('Object Y position').inputValue());
  expect(Math.abs(noteX-(center.x-cameraX)/scale)).toBeLessThan(4);expect(Math.abs(noteY-(center.y-cameraY)/scale)).toBeLessThan(4);
  await page.getByRole('button',{name:'Fit drawing to canvas',exact:true}).click();
  await expect(page.locator('.zoom-value')).not.toHaveText('85%');await expect.poll(async()=>(await bodyPosition(page)).count).toBeGreaterThan(100);
  expect(await teachingState(app)).toEqual(before);
  await page.screenshot({path:join(root,'cued-camera-zoom-pan-note-fit.png')});
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button',{name:'Resume teaching',exact:true}).click();
  await expect(page.locator('.zoom-value')).toHaveText('75%');
  // Let the two-second PCM finish before testing Replay; a second Pause click
  // can legitimately arrive after this short teaching step has completed.
  await expect(page.getByRole('group',{name:'Teaching playback'}).getByText('Teaching step heard')).toBeVisible({timeout:15000});
  expect((await teachingState(app)).stats.complete).toBe(1);
  await page.getByRole('button',{name:'Zoom in',exact:true}).click();await expect(page.locator('.zoom-value')).toHaveText('85%');
  await page.getByRole('button',{name:'Replay',exact:true}).click();await expect(page.locator('.zoom-value')).toHaveText('75%');
 }finally{
  await closeNativeApp(app);
  const target=resolve(directory);if(target.startsWith(root+sep))await rm(target,{recursive:true,force:true,maxRetries:10,retryDelay:100});
 }
});
