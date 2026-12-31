import React from 'react';
import { StyleSheet } from './react-native.js';

const cssInset = (name) => {
  if (typeof window === 'undefined' || !window.CSS?.supports) return 0;
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
};
const readInsets = () => ({
  top: cssInset('--sat'),
  right: cssInset('--sar'),
  bottom: cssInset('--sab'),
  left: cssInset('--sal'),
});
const sameInsets = (a, b) => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

const Ctx = React.createContext({ top: 0, right: 0, bottom: 0, left: 0 });

export const SafeAreaProvider = ({ children }) => {
  const [insets, setInsets] = React.useState(readInsets);
  React.useEffect(() => {
    const update = () => setInsets((prev) => {
      const next = readInsets();
      return sameInsets(prev, next) ? prev : next;
    });
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);
  return <Ctx.Provider value={insets}>{children}</Ctx.Provider>;
};

export const SafeAreaView = ({ children, style, ...rest }) => <div style={{ display:'flex', flexDirection:'column', ...StyleSheet.flatten(style) }}>{children}</div>;
export const useSafeAreaInsets = () => React.useContext(Ctx);
export const useSafeAreaFrame = () => ({ x:0, y:0, width: window.innerWidth, height: window.innerHeight });
export const SafeAreaInsetsContext = Ctx;
export const initialWindowMetrics = { frame: { x:0, y:0, width: window.innerWidth, height: window.innerHeight }, insets: { top: 0, right: 0, bottom: 0, left: 0 } };
export default { SafeAreaProvider, SafeAreaView, useSafeAreaInsets, useSafeAreaFrame, SafeAreaInsetsContext, initialWindowMetrics };
