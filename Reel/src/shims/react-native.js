import React from 'react';
import { getFileUrl } from './react-native-fs.js';

const resolveValue = (v) => {
  if (v && typeof v.__getValue === 'function') return v.__getValue();
  if (typeof v === 'function') return v();
  return v;
};

const DOM_ATTRS = new Set([
  'id', 'className', 'role', 'tabIndex', 'title', 'dir', 'lang', 'draggable',
  'href', 'target', 'rel', 'type', 'name', 'value', 'checked', 'disabled',
  'readOnly', 'autoFocus', 'maxLength', 'minLength', 'rows', 'cols', 'src', 'alt',
  'placeholder', 'multiple', 'accept', 'min', 'max', 'step', 'htmlFor',
]);
const DOM_EVENTS = /^on(Click|DoubleClick|Change|Input|Focus|Blur|KeyDown|KeyUp|KeyPress|MouseDown|MouseUp|MouseLeave|MouseEnter|MouseMove|PointerDown|PointerMove|PointerUp|PointerCancel|PointerOver|PointerEnter|PointerLeave|ContextMenu|Scroll|Wheel|TouchStart|TouchEnd|TouchMove|TouchCancel|Submit|DragStart|DragEnd|DragOver|DragEnter|DragLeave|Drop|Copy|Cut|Paste|Error|Load|AnimationStart|AnimationEnd|AnimationIteration|TransitionEnd|Select)$/;

const domProps = (props = {}) => {
  const out = {};
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style' || k === 'children' || k === 'key' || k === 'ref') continue;
    if (DOM_ATTRS.has(k) || DOM_EVENTS.test(k) || k.startsWith('aria-') || k.startsWith('data-')) out[k] = v;
    else if (k === 'testID') out['data-testid'] = v;
    else if (k === 'accessibilityLabel') out['aria-label'] = v;
    else if (k === 'accessibilityRole') out['role'] = v;
    else if (k === 'accessibilityHint') out['aria-description'] = v;
    else if (k === 'pointerEvents') out['data-pe'] = v;
  }
  return out;
};

const responderProps = (props = {}) => {
  if (!props.onStartShouldSetResponder && !props.onMoveShouldSetResponder && !props.onResponderGrant) return {};
  const synth = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const touch = {
      identifier: 1,
      target: e.currentTarget,
      pageX: e.pageX,
      pageY: e.pageY,
      locationX: e.clientX - r.left,
      locationY: e.clientY - r.top,
      timestamp: Date.now(),
    };
    return { nativeEvent: { ...touch, touches: [touch], changedTouches: [touch] } };
  };
  return {
    onMouseDown: (e) => {
      const ev = synth(e);
      if (props.onStartShouldSetResponder?.(ev) !== false) props.onResponderGrant?.(ev);
    },
    onMouseMove: (e) => { props.onResponderMove?.(synth(e)); },
    onMouseUp: (e) => { props.onResponderRelease?.(synth(e)); },
    onMouseLeave: (e) => { props.onResponderTerminate?.(synth(e)); },
    onTouchStart: (e) => {
      const ev = synth(e);
      if (props.onStartShouldSetResponder?.(ev) !== false) props.onResponderGrant?.(ev);
    },
    onTouchMove: (e) => { props.onResponderMove?.(synth(e)); },
    onTouchEnd: (e) => { props.onResponderRelease?.(synth(e)); },
    onTouchCancel: (e) => { props.onResponderTerminate?.(synth(e)); },
  };
};

const transformToCss = (ops) => {
  if (!Array.isArray(ops)) return ops;
  return ops.map((op) => {
    if (!op || typeof op !== 'object') return '';
    const [key, val] = Object.entries(style(op))[0] || [];
    if (!key) return '';
    const unit = /^(translate|translateX|translateY|perspective)/.test(key) && typeof val === 'number' ? 'px' : '';
    return `${key}(${resolveValue(val)}${unit})`;
  }).filter(Boolean).join(' ');
};

const shadowCss = (s) => {
  const color = s.shadowColor || 'rgba(0,0,0,0.35)';
  const opacity = s.shadowOpacity ?? 1;
  const radius = s.shadowRadius ?? 0;
  const off = s.shadowOffset || { width: 0, height: 0 };
  const x = resolveValue(off.width ?? 0);
  const y = resolveValue(off.height ?? 0);
  const a = color.startsWith('#') && color.length === 7
    ? `${color}${Math.round(Math.min(1, Math.max(0, opacity)) * 255).toString(16).padStart(2, '0')}`
    : color;
  return `${x}px ${y}px ${radius}px ${a}`;
};

const style = (s) => {
  if (!s || typeof s === 'number' || typeof s === 'boolean') return {};
  if (Array.isArray(s)) return Object.assign({}, ...s.filter(Boolean).flatMap((x) => {
    if (typeof x === 'number') return [];
    return [style(x)];
  }));
  if (typeof s === 'string') return { transform: s };
  if (typeof s !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (/^\d+$/.test(k)) continue;
    const r = resolveValue(v);
    if (k === 'transform') { out.transform = transformToCss(r); continue; }
    if (k === 'selectable') { out.userSelect = r ? 'text' : 'none'; continue; }
    if (k === 'pointerEvents') { out.pointerEvents = r === 'box-none' ? 'none' : r === 'box-only' ? 'auto' : r; continue; }
    if (k === 'paddingHorizontal') { out.paddingLeft = r; out.paddingRight = r; continue; }
    if (k === 'paddingVertical') { out.paddingTop = r; out.paddingBottom = r; continue; }
    if (k === 'marginHorizontal') { out.marginLeft = r; out.marginRight = r; continue; }
    if (k === 'marginVertical') { out.marginTop = r; out.marginBottom = r; continue; }
    if (k === 'gap') { out.gap = typeof r === 'number' ? `${r}px` : r; continue; }
    if (k === 'rowGap') { out.rowGap = typeof r === 'number' ? `${r}px` : r; continue; }
    if (k === 'columnGap') { out.columnGap = typeof r === 'number' ? `${r}px` : r; continue; }
    if (k === 'shadowColor' || k === 'shadowOpacity' || k === 'shadowRadius' || k === 'shadowOffset') { out.boxShadow = shadowCss(s); continue; }
    if (k === 'textShadowColor' || k === 'textShadowOffset' || k === 'textShadowRadius') {
      const off = s.textShadowOffset || { width: 0, height: 0 };
      out.textShadow = `${resolveValue(off.width ?? 0)}px ${resolveValue(off.height ?? 0)}px ${s.textShadowRadius ?? 0}px ${s.textShadowColor || 'rgba(0,0,0,0.5)'}`;
      continue;
    }
    if (k === 'elevation') { out.boxShadow = `0 ${Math.min(8, r)}px ${Math.max(4, r * 2)}px rgba(0,0,0,${Math.min(0.45, r * 0.04)})`; continue; }
    if (k === 'fontVariant') { out.fontVariant = Array.isArray(r) ? r.join(' ') : r; continue; }
    if (k === 'textAlignVertical') { out.verticalAlign = r === 'center' ? 'middle' : r; continue; }
    if (k === 'lineHeight' && typeof r === 'number') { out.lineHeight = `${r}px`; continue; }
    if (k === 'letterSpacing' && typeof r === 'number') { out.letterSpacing = `${r}px`; continue; }
    if (k === 'resizeMode' || k === 'includeFontPadding' || k === 'tintColor') continue;
    if (r === undefined || r === null) continue;
    out[k] = r && typeof r === 'object' && !Array.isArray(r) ? style(r) : r;
  }
  return out;
};

const pickText = (children) => {
  if (children == null) return '';
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(pickText).join('');
  return '';
};

const attachNodeMethods = (node) => {
  if (!node || node.__reelPatched) return node;
  node.__reelPatched = true;
  node.measure = (cb) => {
    const r = node.getBoundingClientRect();
    cb?.(0, 0, r.width, r.height, r.left, r.top);
  };
  node.measureInWindow = (cb) => {
    const r = node.getBoundingClientRect();
    cb?.(r.left, r.top, r.width, r.height);
  };
  node.setNativeProps = (props = {}) => {
    if (props.style) Object.assign(node.style, style(props.style));
  };
  return node;
};

const assignRef = (ref, node) => {
  attachNodeMethods(node);
  if (typeof ref === 'function') ref(node);
  else if (ref) ref.current = node;
};

export const View = React.forwardRef(function View(props, ref) {
  const { style: s, children, ...rest } = props;
  return <div ref={(node) => assignRef(ref, node)} {...domProps(rest)} {...responderProps(rest)} style={{ display: 'flex', flexDirection: 'column', boxSizing: 'border-box', position: 'relative', minWidth: 0, minHeight: 0, ...style(s) }}>{children}</div>;
});

export const Text = React.forwardRef(function Text(props, ref) {
  const { style: s, numberOfLines, children, ...rest } = props;
  const lineClamp = numberOfLines ? { overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: numberOfLines, WebkitBoxOrient: 'vertical' } : {};
  return <span ref={(node) => assignRef(ref, node)} {...domProps(rest)} style={{ display: 'inline-block', minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', ...lineClamp, ...style(s) }}>{children}</span>;
});

export const ScrollView = React.forwardRef(function ScrollView(props, ref) {
  const { style: s, contentContainerStyle, horizontal, onScroll, onEndReached, onEndReachedThreshold = 0.5, children, ...rest } = props;
  const handleScroll = (e) => {
    onScroll?.(e);
    if (onEndReached) {
      const el = e?.currentTarget;
      if (el) {
        const dist = horizontal ? el.scrollWidth - el.clientWidth - el.scrollLeft : el.scrollHeight - el.clientHeight - el.scrollTop;
        const total = horizontal ? el.clientWidth : el.clientHeight;
        if (dist <= total * onEndReachedThreshold) onEndReached({ distanceFromEnd: dist });
      }
    }
  };
  return (
    <div ref={(node) => assignRef(ref, node)} {...domProps(rest)} onScroll={handleScroll} style={{ ...style(s), display: 'flex', flexDirection: 'column', overflowX: horizontal ? 'auto' : 'hidden', overflowY: 'auto', minWidth: 0, minHeight: 0, WebkitOverflowScrolling: 'touch', touchAction: horizontal ? 'pan-x' : 'pan-y' }}>
      <div style={{ display: 'flex', flexDirection: horizontal ? 'row' : 'column', minWidth: 0, boxSizing: 'border-box', flexShrink: horizontal ? 0 : undefined, width: horizontal ? 'max-content' : '100%', ...style(contentContainerStyle) }}>{children}</div>
    </div>
  );
});

export const FlatList = React.forwardRef(function FlatList(props, ref) {
  const { data = [], renderItem, keyExtractor, style: s, contentContainerStyle, ListEmptyComponent, ListHeaderComponent, ListFooterComponent, ItemSeparatorComponent, horizontal, numColumns, onScroll, onEndReached, onEndReachedThreshold = 0.5, scrollEnabled = true, ...rest } = props;
  const items = (data || []).map((item, index) => {
    const key = keyExtractor ? keyExtractor(item, index) : (item?.id ?? index);
    const sep = ItemSeparatorComponent && index > 0
      ? (typeof ItemSeparatorComponent === 'function' ? <ItemSeparatorComponent /> : ItemSeparatorComponent)
      : null;
    return <React.Fragment key={key}>{sep}{renderItem({ item, index, separators: { highlight: () => {}, unhighlight: () => {}, updateProps: () => {} } })}</React.Fragment>;
  });
  const isEmpty = !data || data.length === 0;
  const grid = numColumns > 1 ? { display: 'grid', gridTemplateColumns: `repeat(${numColumns}, minmax(0, 1fr))`, gap: 10 } : {};
  const handleScroll = (e) => {
    onScroll?.(e);
    if (!onEndReached) return;
    const el = e.currentTarget;
    const dist = horizontal ? el.scrollWidth - el.clientWidth - el.scrollLeft : el.scrollHeight - el.clientHeight - el.scrollTop;
    const total = horizontal ? el.clientWidth : el.clientHeight;
    if (dist <= total * onEndReachedThreshold) onEndReached({ distanceFromEnd: dist });
  };
  return (
    <div ref={(node) => assignRef(ref, node)} {...domProps(rest)} onScroll={handleScroll} style={{ display: 'flex', flexDirection: horizontal ? 'row' : 'column', overflowY: scrollEnabled ? 'auto' : 'visible', overflowX: horizontal ? (scrollEnabled ? 'auto' : 'visible') : 'hidden', minWidth: 0, minHeight: 0, maxWidth: '100%', WebkitOverflowScrolling: 'touch', touchAction: scrollEnabled ? (horizontal ? 'pan-x' : 'pan-y') : 'auto', ...grid, ...style(s), ...style(contentContainerStyle) }}>
      {ListHeaderComponent ? (typeof ListHeaderComponent === 'function' ? <ListHeaderComponent /> : ListHeaderComponent) : null}
      {isEmpty && ListEmptyComponent ? (typeof ListEmptyComponent === 'function' ? <ListEmptyComponent /> : ListEmptyComponent) : items}
      {ListFooterComponent ? (typeof ListFooterComponent === 'function' ? <ListFooterComponent /> : ListFooterComponent) : null}
    </div>
  );
});

export const TouchableOpacity = React.forwardRef(function TouchableOpacity({ style: s, onPress, onLongPress, disabled, activeOpacity, children, ...rest }, ref) {
  const [pressed, setPressed] = React.useState(false);
  const ext = domProps(rest);
  const wrap = (own, extFn) => (e) => { own(e); if (typeof extFn === 'function') extFn(e); };
  return (
    <div
      ref={(node) => assignRef(ref, node)}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : wrap((e) => onPress?.(e), ext.onClick)}
      onKeyDown={disabled ? undefined : wrap((e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress?.(e); } }, ext.onKeyDown)}
      onContextMenu={wrap((e) => { if (onLongPress) { e.preventDefault(); onLongPress(e); } }, ext.onContextMenu)}
      onMouseDown={wrap(() => setPressed(true), ext.onMouseDown)}
      onMouseUp={wrap(() => setPressed(false), ext.onMouseUp)}
      onMouseLeave={wrap(() => setPressed(false), ext.onMouseLeave)}
      {...ext}
      style={{ boxSizing: 'border-box', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : (pressed ? (activeOpacity ?? 0.7) : 1), display: 'flex', flexDirection: 'column', alignItems: 'stretch', textAlign: 'left', minWidth: 0, flexShrink: 1, ...style(s) }}
    >
      {children}
    </div>
  );
});

export const Pressable = TouchableOpacity;

export const TextInput = React.forwardRef(function TextInput({ style: s, value, onChangeText, onSubmitEditing, placeholder, placeholderTextColor, secureTextEntry, multiline, autoCapitalize, autoCorrect, ...rest }, ref) {
  const common = { border: 'none', outline: 'none', background: 'transparent', font: 'inherit', color: 'inherit', padding: 0, margin: 0, width: '100%', minWidth: 0, boxSizing: 'border-box', ...style(s) };
  if (placeholderTextColor) common['--placeholder'] = placeholderTextColor;
  const onKeyDown = (e) => { if (e.key === 'Enter' && !multiline) onSubmitEditing?.(e); };
  if (multiline) return <textarea ref={ref} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChangeText?.(e.target.value)} onKeyDown={onKeyDown} style={{ resize: 'vertical', ...common }} {...domProps(rest)} />;
  return <input ref={ref} type={secureTextEntry ? 'password' : 'text'} value={value ?? ''} placeholder={placeholder} autoCapitalize={autoCapitalize} autoCorrect={autoCorrect ? 'on' : 'off'} onChange={(e) => onChangeText?.(e.target.value)} onKeyDown={onKeyDown} style={common} {...domProps(rest)} />;
});

export const Image = React.forwardRef(function Image({ source, style: s, resizeMode, ...rest }, ref) {
  const uri = typeof source === 'string' ? source : source?.uri;
  const resolved = uri ? (getFileUrl(uri) || uri) : null;
  if (!resolved) return <div ref={ref} style={style(s)} {...domProps(rest)} />;
  return <img ref={ref} src={resolved} alt="" style={{ objectFit: resizeMode === 'contain' ? 'contain' : 'cover', ...style(s) }} {...domProps(rest)} />;
});

export const Modal = ({ visible, transparent, animationType, onRequestClose, children }) => {
  if (!visible) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: transparent ? 'rgba(0,0,0,0.4)' : '#120d27', display: 'flex', flexDirection: 'column' }}>
      {children}
    </div>
  );
};

export const Switch = ({ value, onValueChange, disabled }) => (
  <label style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0, opacity: disabled ? 0.5 : 1 }}>
    <input type="checkbox" checked={!!value} disabled={disabled} onChange={(e) => onValueChange?.(e.target.checked)} style={{ width: 40, height: 22 }} />
  </label>
);

export const ActivityIndicator = ({ size = 'small', color = '#8b5cff' }) => {
  const px = size === 'large' ? 32 : 18;
  return <div style={{ width: px, height: px, border: `3px solid ${color}33`, borderTopColor: color, borderRadius: '50%', animation: 'reel-spin 0.8s linear infinite' }} />;
};

export const StatusBar = () => null;
export const SafeAreaView = View;
export const KeyboardAvoidingView = View;
export const ImageBackground = ({ source, style: s, children, ...rest }) => {
  const uri = typeof source === 'string' ? source : source?.uri;
  const resolved = uri ? (getFileUrl(uri) || uri) : undefined;
  return <div style={{ backgroundImage: resolved ? `url(${resolved})` : undefined, backgroundSize: 'cover', backgroundPosition: 'center', ...style(s) }} {...domProps(rest)}>{children}</div>;
};

export const StyleSheet = {
  create: (obj) => obj,
  flatten: (s) => style(s),
  compose: (a, b) => style([a, b]),
  hairlineWidth: 1,
  absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  absoluteFillObject: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
};

export const Platform = {
  OS: 'web',
  select: (obj) => (obj?.web ?? obj?.default),
  Version: 'web',
};

export const Dimensions = {
  get: () => ({ width: window.innerWidth, height: window.innerHeight, scale: window.devicePixelRatio || 1, fontScale: 1 }),
  addEventListener: () => ({ remove: () => {} }),
};

const interpolateRange = (x, input, output, extrapolate, left, right) => {
  if (!input || !output || input.length < 2 || output.length < 2) return output?.[0] ?? x;
  let idx = 0;
  while (idx < input.length - 2 && x >= input[idx + 1]) idx++;
  const denom = input[idx + 1] - input[idx];
  const t = denom === 0 ? 0 : (x - input[idx]) / denom;
  const modeL = left || extrapolate || 'extend';
  const modeR = right || extrapolate || 'extend';
  const mode = x < input[idx] ? modeL : x > input[idx + 1] ? modeR : 'extend';
  let f = t;
  if (mode === 'clamp') f = Math.min(1, Math.max(0, t));
  else if (mode === 'identity') return x;
  return output[idx] + f * (output[idx + 1] - output[idx]);
};

class AnimatedNode {
  constructor(value = 0) { this._value = value; }
  __getValue() { return resolveValue(this._value); }
  interpolate(config = {}) {
    const parent = this;
    return new AnimatedNode(() => interpolateRange(parent.__getValue(), config.inputRange, config.outputRange, config.extrapolate, config.extrapolateLeft, config.extrapolateRight));
  }
}

class AnimatedValue extends AnimatedNode {
  constructor(v = 0) {
    super(v);
    this._offset = 0;
    this._listeners = new Map();
    this._id = 0;
  }
  setValue(v) { this._value = v; this._notify(); }
  setOffset(o) { this._offset = o; this._notify(); }
  flattenOffset() { this._value = this.__getValue(); this._offset = 0; }
  extractOffset() { this._offset = this.__getValue(); this._value = 0; }
  __getValue() { return resolveValue(this._value) + this._offset; }
  addListener(cb) { const id = ++this._id; this._listeners.set(id, cb); return id; }
  removeListener(id) { this._listeners.delete(id); }
  removeAllListeners() { this._listeners.clear(); }
  _notify() { const value = this.__getValue(); this._listeners.forEach((cb) => cb({ value })); }
  resetAnimation(cb) { cb?.({ finished: true }); }
  stopAnimation(cb) { cb?.({ finished: true }); }
}

const animatedBinary = (fn) => (a, b) => new AnimatedNode(() => fn(resolveValue(a?.__getValue?.() ?? a), resolveValue(b?.__getValue?.() ?? b)));
const animatedUnary = (fn) => (a) => new AnimatedNode(() => fn(resolveValue(a?.__getValue?.() ?? a)));

const animatedAction = (node, config = {}) => ({
  start: (cb) => {
    if (node && typeof node.setValue === 'function' && 'toValue' in config) {
      node.setValue(resolveValue(config.toValue));
    }
    cb?.({ finished: true });
  },
  stop: () => {},
  reset: () => {},
});

export const Animated = {
  View,
  Text,
  Image,
  ScrollView,
  createAnimatedComponent: (c) => c,
  Value: AnimatedValue,
  ValueXY: class {
    constructor({ x = 0, y = 0 } = {}) { this.x = new AnimatedValue(x); this.y = new AnimatedValue(y); }
    setValue({ x, y }) { this.x.setValue(x); this.y.setValue(y); }
    setOffset({ x, y }) { this.x.setOffset(x); this.y.setOffset(y); }
    flattenOffset() { this.x.flattenOffset(); this.y.flattenOffset(); }
    extractOffset() { this.x.extractOffset(); this.y.extractOffset(); }
    addListener(cb) { const a = this.x.addListener(cb); const b = this.y.addListener(cb); return { x: a, y: b }; }
    removeListener(id) { this.x.removeListener(id?.x); this.y.removeListener(id?.y); }
    stopAnimation(cb) { cb?.({ finished: true }); }
    resetAnimation(cb) { cb?.({ finished: true }); }
    __getValue() { return { x: this.x.__getValue(), y: this.y.__getValue() }; }
  },
  timing: (node, config) => animatedAction(node, config),
  spring: (node, config) => animatedAction(node, config),
  decay: (node) => animatedAction(node),
  parallel: (items, config) => ({ start: (cb) => { items.forEach((i) => i?.start?.()); cb?.({ finished: true }); }, stop: () => {} }),
  sequence: (items) => ({ start: (cb) => { items.forEach((i) => i?.start?.()); cb?.({ finished: true }); }, stop: () => {} }),
  delay: () => ({ start: (cb) => cb?.({ finished: true }), stop: () => {} }),
  loop: (item) => ({ start: (cb) => { item?.start?.(); cb?.({ finished: true }); }, stop: () => {} }),
  stagger: () => ({ start: (cb) => cb?.({ finished: true }), stop: () => {} }),
  event: () => () => {},
  add: animatedBinary((a, b) => a + b),
  subtract: animatedBinary((a, b) => a - b),
  multiply: animatedBinary((a, b) => a * b),
  divide: animatedBinary((a, b) => a / b),
  modulo: animatedBinary((a, b) => a % b),
  diffClamp: (a, min, max) => new AnimatedNode(() => Math.min(max, Math.max(min, a.__getValue()))),
  abs: animatedUnary(Math.abs),
  floor: animatedUnary(Math.floor),
  ceil: animatedUnary(Math.ceil),
  round: animatedUnary(Math.round),
  sqrt: animatedUnary(Math.sqrt),
  min: (...xs) => new AnimatedNode(() => Math.min(...xs.map((x) => resolveValue(x?.__getValue?.() ?? x)))),
  max: (...xs) => new AnimatedNode(() => Math.max(...xs.map((x) => resolveValue(x?.__getValue?.() ?? x)))),
  cond: (c, a, b) => new AnimatedNode(() => (c.__getValue() ? resolveValue(a?.__getValue?.() ?? a) : resolveValue(b?.__getValue?.() ?? b))),
};

const withEasing = (fn) => {
  fn.in = (f) => (t) => f(t);
  fn.out = (f) => (t) => 1 - f(1 - t);
  fn.inOut = (f) => (t) => (t < 0.5 ? f(t * 2) / 2 : 1 - f((1 - t) * 2) / 2);
  return fn;
};

export const Easing = withEasing(Object.assign((t) => t, {
  linear: (t) => t,
  ease: (t) => t,
  quad: (t) => t * t,
  cubic: (t) => t * t * t,
  poly: (n) => (t) => Math.pow(t, n),
  sin: (t) => 1 - Math.cos((t * Math.PI) / 2),
  cos: (t) => Math.sin((t * Math.PI) / 2),
  exp: (t) => Math.pow(2, 10 * (t - 1)),
  circle: (t) => 1 - Math.sqrt(1 - t * t),
  back: () => (t) => t,
  elastic: () => (t) => t,
  bounce: (t) => t,
  bezier: () => (t) => t,
  step0: (t) => (t > 0 ? 1 : 0),
  step1: (t) => (t >= 1 ? 1 : 0),
}));

export const PermissionsAndroid = {
  PERMISSIONS: { READ_MEDIA_AUDIO: 'READ_MEDIA_AUDIO', POST_NOTIFICATIONS: 'POST_NOTIFICATIONS', READ_EXTERNAL_STORAGE: 'READ_EXTERNAL_STORAGE' },
  RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
  request: async () => 'granted',
  requestMultiple: async (perms) => Object.fromEntries(perms.map((p) => [p, 'granted'])),
};

export const Linking = {
  openURL: async (url) => { window.open(url, '_blank', 'noopener'); },
  getInitialURL: async () => window.location.href,
  addEventListener: () => ({ remove: () => {} }),
};

export const Keyboard = {
  addListener: () => ({ remove: () => {} }),
  removeListener: () => {},
  dismiss: () => {},
  isVisible: () => false,
};
export const DeviceEventEmitter = { addListener: () => ({ remove: () => {} }), removeAllListeners: () => {}, emit: () => {} };

export const Alert = {
  alert: (title, message, buttons) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    if (!buttons || buttons.length === 0) { window.alert(text); return; }
    if (buttons.length === 1) { window.alert(text); buttons[0]?.onPress?.(); return; }
    const cancel = buttons.find((b) => b.style === 'cancel') || buttons[buttons.length - 1];
    const action = buttons.find((b) => b.style !== 'cancel') || buttons[0];
    const ok = window.confirm(text);
    (ok ? action : cancel)?.onPress?.();
  },
};

export const AppRegistry = { registerComponent: () => {} };
export const NativeModules = {};
export const BackHandler = { addEventListener: () => ({ remove: () => {} }) };
export const Vibration = { vibrate: () => {} };
export const useWindowDimensions = () => ({ width: window.innerWidth, height: window.innerHeight, scale: window.devicePixelRatio || 1, fontScale: 1 });
export const I18nManager = { isRTL: false, allowRTL: () => {}, forceRTL: () => {}, getConstants: () => ({ isRTL: false, doLeftAndRightSwapInRTL: false }) };
export const Appearance = { getColorScheme: () => 'dark', addChangeListener: () => ({ remove: () => {} }) };
export const useColorScheme = () => 'dark';
export const PixelRatio = { get: () => (window.devicePixelRatio || 1), getFontScale: () => 1, roundToNearestPixel: (n) => Math.round(n) };
export const LogBox = { ignoreLogs: () => {}, ignoreAllLogs: () => {} };
export const InteractionManager = { runAfterInteractions: (fn) => { const p = Promise.resolve().then(fn); return { cancel: () => {}, then: p.then.bind(p) }; }, createInteractionHandle: () => 1, clearInteractionHandle: () => {} };
export const UIManager = {
  measure: (node, cb) => {
    const el = node?.current || node;
    if (el?.getBoundingClientRect) attachNodeMethods(el).measure(cb);
    else cb?.(0, 0, 0, 0, 0, 0);
  },
  setLayoutAnimationEnabledExperimental: () => {},
};
export const findNodeHandle = () => null;

export default { View, Text, ScrollView, FlatList, TouchableOpacity, Pressable, TextInput, Image, Modal, Switch, ActivityIndicator, StatusBar, SafeAreaView, KeyboardAvoidingView, ImageBackground, StyleSheet, Platform, Dimensions, Animated, Easing, PermissionsAndroid, Linking, Keyboard, DeviceEventEmitter, Alert, AppRegistry, NativeModules, BackHandler, Vibration, useWindowDimensions, I18nManager, Appearance, useColorScheme, PixelRatio, LogBox, InteractionManager, UIManager, findNodeHandle };
