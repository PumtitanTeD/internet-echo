import { MatrixRain } from './MatrixRain';

export function CyberBackground() {
  return (
    <div className="cyber-bg" aria-hidden="true">
      <div className="cyber-bg__glow" />
      <div className="cyber-bg__grid" />
      <MatrixRain />
      <div className="cyber-bg__scanlines" />
      <div className="cyber-bg__vignette" />
    </div>
  );
}
