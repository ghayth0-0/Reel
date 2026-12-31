import React from 'react';
import { StyleSheet } from './react-native.js';

const clean = (props) => {
  const out = {};
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'children' || k === 'key' || k === 'ref') continue;
    if (k === 'style') { out.style = StyleSheet.flatten(v); continue; }
    if (k === 'pointerEvents') { out.pointerEvents = v === 'none' ? 'none' : 'auto'; continue; }
    out[k] = v;
  }
  return out;
};

const Svg = ({ children, ...rest }) => (
  <svg {...clean(rest)} xmlns="http://www.w3.org/2000/svg">{children}</svg>
);
export default Svg;
export const Rect = (p) => <rect {...clean(p)} />;
export const Circle = (p) => <circle {...clean(p)} />;
export const Line = (p) => <line {...clean(p)} />;
export const Path = (p) => <path {...clean(p)} />;
export const G = (p) => <g {...clean(p)}>{p.children}</g>;
export const Defs = (p) => <defs {...clean(p)}>{p.children}</defs>;
export const LinearGradient = (p) => <linearGradient {...clean(p)}>{p.children}</linearGradient>;
export const Stop = (p) => <stop {...clean(p)} />;
export const Polyline = (p) => <polyline {...clean(p)} />;
export const Polygon = (p) => <polygon {...clean(p)} />;
export const Ellipse = (p) => <ellipse {...clean(p)} />;
export const TSpan = (p) => <tspan {...clean(p)}>{p.children}</tspan>;
export const ClipPath = (p) => <clipPath {...clean(p)}>{p.children}</clipPath>;
export const Pattern = (p) => <pattern {...clean(p)}>{p.children}</pattern>;
export const Mask = (p) => <mask {...clean(p)}>{p.children}</mask>;
export const Use = (p) => <use {...clean(p)} />;
export const Text = (p) => <text {...clean(p)}>{p.children}</text>;

