import React from 'react';

import { StyleSheet } from './react-native.js';

export const GestureHandlerRootView = ({ children, style }) => (
  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', ...(StyleSheet.flatten?.(style) || style || {}) }}>
    {children}
  </div>
);

const makeGesture = () => {
  const g = {};
  // Chainable no-op for any Gesture builder/config/callback method.
  return new Proxy(g, {
    get(_target, prop) {
      if (prop === '__isGestureShim') return true;
      if (prop === 'toString') return () => '[GestureShim]';
      // Common value-y props just in case.
      if (prop === 'handlerTag') return 0;
      return (..._args) => g;
    },
  });
};

export const Gesture = {
  Pan: () => makeGesture(),
  Tap: () => makeGesture(),
  LongPress: () => makeGesture(),
  Fling: () => makeGesture(),
  Pinch: () => makeGesture(),
  Rotation: () => makeGesture(),
  ForceTouch: () => makeGesture(),
  Native: () => makeGesture(),
  Manual: () => makeGesture(),
  Hover: () => makeGesture(),
  Race: (..._gs) => makeGesture(),
  Simultaneous: (..._gs) => makeGesture(),
  Exclusive: (..._gs) => makeGesture(),
};

export const GestureDetector = ({ children }) => <>{children}</>;
export const Swipeable = ({ children }) => <>{children}</>;
export const RectButton = ({ children, style, ...rest }) => (
  <button type="button" style={StyleSheet.flatten?.(style) || style} {...rest}>{children}</button>
);
export const BorderlessButton = ({ children, style, ...rest }) => (
  <button type="button" style={StyleSheet.flatten?.(style) || style} {...rest}>{children}</button>
);
export const ScrollView = (props) => <div {...props} />;
export const FlatList = ({ data = [], renderItem, keyExtractor }) => (
  <div>{data.map((item, index) => <React.Fragment key={keyExtractor ? keyExtractor(item, index) : index}>{renderItem?.({ item, index })}</React.Fragment>)}</div>
);
export const State = { UNDETERMINED: 0, FAILED: 1, BEGAN: 2, CANCELLED: 3, ACTIVE: 4, END: 5 };
export const Directions = { RIGHT: 1, LEFT: 2, UP: 4, DOWN: 8 };

export default { GestureHandlerRootView, Gesture, GestureDetector, Swipeable, RectButton, BorderlessButton, State, Directions };