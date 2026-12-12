import { useId } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { ExplorationRate, ExplorationStatus } from '../useVisualExploration';
export type AnimationControlsProps = {
  status: ExplorationStatus; rate: ExplorationRate; loop: boolean; loopAvailable: boolean;
  reducedMotion?: boolean; disabled?: boolean;
  elapsedMs?: number; durationMs?: number; onSeek?: (positionMs: number) => void; onSeekCommit?: () => void;
  onPlay: () => void; onPause: () => void; onReplay: () => void;
  onRateChange: (rate: ExplorationRate) => void; onLoopChange: (loop: boolean) => void;
};
export default function AnimationControls({ status, rate, loop, loopAvailable, reducedMotion, disabled, onPlay, onPause, onReplay, onRateChange, onLoopChange, elapsedMs = 0, durationMs = 0, onSeek, onSeekCommit }: AnimationControlsProps) {
  const speedId = useId(), helpId = useId();
  const playing = status === 'playing', unavailable = disabled || status === 'unavailable';
  return <div className="animation-controls playback-controls" role="group" aria-label="Animation exploration">
    <button type="button" className="button secondary compact" disabled={unavailable} aria-label={playing ? 'Pause animation' : 'Play animation'} onClick={playing ? onPause : onPlay}>{playing ? <Pause size={15} /> : <Play size={15} />}{playing ? 'Pause' : 'Play'}</button>
    <button type="button" className="button secondary compact" disabled={unavailable} aria-label="Replay animation" onClick={onReplay}><RotateCcw size={15} />Replay</button>
    <label htmlFor={speedId}>Speed</label>
    <select id={speedId} aria-label="Animation speed" value={rate} disabled={unavailable || reducedMotion} onChange={event => onRateChange(Number(event.target.value) as ExplorationRate)}>{([.5, 1, 1.5, 2] as const).map(value => <option key={value} value={value}>{value}×</option>)}</select>
    <label className="animation-loop"><input type="checkbox" aria-label="Loop animation" checked={loop} disabled={unavailable || !loopAvailable || reducedMotion} aria-describedby={!loopAvailable || reducedMotion ? helpId : undefined} onChange={event => onLoopChange(event.target.checked)} />Loop</label>
    <span role="status">{status === 'ready' ? 'Animation exploration · pauses teaching' : playing ? 'Silent · playing' : status === 'completed' ? 'Silent · finished' : 'Silent · paused'}</span>
    {onSeek && durationMs > 0 && !reducedMotion && <div className="animation-scrubber"><label>Position<input type="range" aria-label="Animation position" min={0} max={durationMs} step={1} value={elapsedMs} disabled={unavailable || reducedMotion} onChange={event=>onSeek(Number(event.target.value))} onPointerUp={onSeekCommit} onKeyUp={onSeekCommit} onBlur={onSeekCommit}/></label><output>{(elapsedMs/1000).toFixed(1)} / {(durationMs/1000).toFixed(1)} s</output><button type="button" className="text-button" aria-label="Show starting position" title="Show starting position" disabled={unavailable || reducedMotion} onClick={()=>{onSeek(0);onSeekCommit?.();}}>Start</button></div>}
    {reducedMotion ? <small id={helpId}>Reduced motion shows the endpoint pose. Loop is off.</small> : !loopAvailable ? <small id={helpId}>Loop is available for closed paths.</small> : null}
  </div>;
}
