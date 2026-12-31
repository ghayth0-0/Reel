import React from 'react';
export const enableScreens = () => {};
export const screensEnabled = () => false;
export const Screen = ({ children }) => <>{children}</>;
export const ScreenContainer = ({ children }) => <>{children}</>;
export const NativeScreen = Screen;
export const NativeScreenContainer = ScreenContainer;
export default { enableScreens, screensEnabled, Screen, ScreenContainer };