import type {AudioSegment} from '../../../../../packages/voice/src/contracts';

const MAX_BYTES=8*1024*1024;
const RATES=new Set([8000,16000,22050,24000,44100,48000]);
const GUID_TAIL=[0,0,16,0,128,0,0,170,0,56,155,113];

/** Decode bounded, self-describing WAV audio; retain its real sample clock.
 * PCM/IEEE formats: learn.microsoft.com/windows/win32/api/mmreg/ns-mmreg-waveformatex
 * Extended GUID: learn.microsoft.com/windows/win32/api/mmreg/ns-mmreg-waveformatextensible
 */
export function decodeGnaniWav(bytes:Uint8Array):AudioSegment{
  let description=`${bytes.length} bytes`;
  const invalid=(reason:string)=>new Error(`Gnani audio could not be read (${reason}; ${description}). Retry, and report these format details if it continues.`);
  if(bytes.length<44||bytes.length>MAX_BYTES)throw invalid('unsupported audio size');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),tag=(offset:number)=>String.fromCharCode(...bytes.subarray(offset,offset+4));
  if(tag(0)!=='RIFF'||tag(8)!=='WAVE')throw invalid('response is not a WAV container');
  const declared=view.getUint32(4,true),streamed=declared===0||declared===0xffffffff;
  if(!streamed&&declared+8!==bytes.length)throw invalid('incomplete RIFF length');
  let format:{codec:number;channels:number;rate:number;bits:number;align:number}|undefined,data:Uint8Array|undefined,offset=12;
  while(offset+8<=bytes.length){
    const id=tag(offset),declaredSize=view.getUint32(offset+4,true),start=offset+8;
    const openData=id==='data'&&streamed&&(declaredSize===0||declaredSize===0xffffffff);
    const size=openData?bytes.length-start:declaredSize,end=start+size;
    if(end>bytes.length)throw invalid('truncated audio chunk');
    if(id==='fmt '){
      if(format||size<16)throw invalid('invalid format header');
      let codec=view.getUint16(start,true);const channels=view.getUint16(start+2,true),rate=view.getUint32(start+4,true),byteRate=view.getUint32(start+8,true),align=view.getUint16(start+12,true),bits=view.getUint16(start+14,true);
      description=`WAV format ${codec}, ${rate} Hz, ${channels} channel(s), ${bits} bit, ${bytes.length} bytes`;
      if(!RATES.has(rate)||![1,2].includes(channels))throw invalid('unsupported sample rate or channel count');
      if(size>=18&&view.getUint16(start+16,true)>size-18)throw invalid('truncated format extension');
      if(codec===0xfffe){
        if(size<40||view.getUint16(start+16,true)<22)throw invalid('incomplete extended format');
        const validBits=view.getUint16(start+18,true);if(validBits>bits)throw invalid('invalid sample precision');
        codec=view.getUint32(start+24,true);
        if(!GUID_TAIL.every((value,index)=>bytes[start+28+index]===value))throw invalid('unsupported extended audio encoding');
      }
      if(codec!==1&&codec!==3)throw invalid('unsupported audio encoding');
      if(codec===1?![8,16,24,32].includes(bits):![32,64].includes(bits))throw invalid('unsupported sample precision');
      if(align!==channels*bits/8||byteRate!==rate*align)throw invalid('inconsistent audio frame sizes');
      format={codec,channels,rate,bits,align};
    }
    if(id==='data'){
      if(data||size===0||openData&&!format)throw invalid('invalid sample data');data=bytes.subarray(start,end);
    }
    offset=end+(size%2);
    // A complete HTTP response with unknown streaming lengths ends at its data.
    if(openData&&end===bytes.length){offset=end;break;}
  }
  if(!format||!data||offset!==bytes.length)throw invalid('missing or incomplete audio chunks');
  if(data.length%format.align)throw invalid('incomplete audio frame');
  const frames=data.length/format.align;if(frames/format.rate>300)throw invalid('audio exceeds five minutes');
  const pcm=new DataView(data.buffer,data.byteOffset,data.byteLength),samples=new Float32Array(frames),width=format.bits/8;
  const sample=(offset:number)=>{
    if(format.codec===3)return format.bits===32?pcm.getFloat32(offset,true):pcm.getFloat64(offset,true);
    if(format.bits===8)return (pcm.getUint8(offset)-128)/128;
    if(format.bits===16)return pcm.getInt16(offset,true)/32768;
    if(format.bits===24)return ((pcm.getUint8(offset)|pcm.getUint8(offset+1)<<8|pcm.getUint8(offset+2)<<16)<<8>>8)/8388608;
    return pcm.getInt32(offset,true)/2147483648;
  };
  for(let frame=0;frame<frames;frame++){
    let mixed=0;for(let channel=0;channel<format.channels;channel++){const value=sample(frame*format.align+channel*width);if(!Number.isFinite(value))throw invalid('non-finite audio samples');mixed+=value/format.channels;}
    samples[frame]=Math.max(-1,Math.min(1,mixed));
  }
  return {samples,sampleRate:format.rate};
}
