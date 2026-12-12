// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const io=vi.hoisted(()=>({configuration:vi.fn(),setGnaniKey:vi.fn(),clearGnaniKey:vi.fn(),save:vi.fn(),synthesize:vi.fn(),cancel:vi.fn()}));
vi.mock('../bridge',()=>({bridge:{getVoiceConfiguration:io.configuration,setGnaniKey:io.setGnaniKey,clearGnaniKey:io.clearGnaniKey,saveVoiceConfiguration:io.save,synthesizeSpeech:io.synthesize,cancelSpeech:io.cancel}}));
import VoiceSettings from './VoiceSettings';
const config={provider:'local',voiceId:'',voiceName:'',modelId:'default',stability:.5,similarityBoost:.75,style:0,hasKey:false,hasGnaniKey:false,revision:0};
beforeEach(()=>{vi.resetAllMocks();io.configuration.mockResolvedValue(config);io.save.mockImplementation(async settings=>({...settings,hasGnaniKey:true,revision:1}));});
afterEach(cleanup);

it('connects and activates Gnani AI voice while keeping the key masked',async()=>{
  const pause=vi.fn(async()=>{});
  io.setGnaniKey.mockResolvedValue({...config,hasGnaniKey:true,gnani:{modelId:'timbre-v3.0',voiceId:'Shivani',language:'auto'}});
  render(<VoiceSettings desktop beforeChange={pause}/>);
  const input=await screen.findByLabelText('Gnani AI API key');
  expect(screen.queryByLabelText('Gnani AI API key')).not.toBeNull();
  fireEvent.change(input,{target:{value:'fixture-gnani-not-real'}});
  fireEvent.click(screen.getByRole('button',{name:'Connect Gnani AI'}));
  await waitFor(()=>expect(io.setGnaniKey).toHaveBeenCalledWith('fixture-gnani-not-real',expect.objectContaining({modelId:'timbre-v3.0',voiceId:'Shivani'})));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Use Gnani voice'})).toBeEnabled());
  expect(input).toHaveValue('');
  fireEvent.click(screen.getByRole('button',{name:'Use Gnani voice'}));
  await waitFor(()=>expect(io.save).toHaveBeenCalledWith(expect.objectContaining({provider:'gnani',gnani:expect.objectContaining({voiceId:'Shivani'})})));
  expect(pause).toHaveBeenCalled();
});

it('filters Gnani voices for the selected model and language',async()=>{
  io.configuration.mockResolvedValue({...config,hasGnaniKey:true});
  render(<VoiceSettings desktop beforeChange={async()=>{}}/>);
  await waitFor(()=>expect(screen.getByLabelText('Gnani model')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Gnani model'),{target:{value:'timbre-v2.5'}});
  fireEvent.change(screen.getByLabelText('Gnani language'),{target:{value:'hi-en'}});
  expect(screen.getByLabelText('Gnani voice')).toHaveValue('Poorvi');
  expect(screen.queryByRole('option',{name:'Shivani'})).toBeNull();
});

it('keeps a failed Gnani key masked in memory for retry',async()=>{
  io.configuration.mockResolvedValue(config);
  io.setGnaniKey.mockRejectedValueOnce(new Error('Gnani audio could not be read.'));
  render(<VoiceSettings desktop beforeChange={async()=>{}}/>);
  const input=await screen.findByLabelText('Gnani AI API key');
  fireEvent.change(input,{target:{value:'fixture-retry-key'}});
  fireEvent.click(screen.getByRole('button',{name:'Connect Gnani AI'}));
  await screen.findByRole('alert');
  expect(input).toHaveValue('fixture-retry-key');
  expect(input).toHaveAttribute('type','password');
  expect(screen.getByRole('button',{name:'Connect Gnani AI'})).toBeEnabled();
  expect(io.save).not.toHaveBeenCalled();
});
