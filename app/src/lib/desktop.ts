/** Bridge zur Electron-Desktop-App (window.openframeDesktop aus preload.cjs). */
export interface OpenFrameDesktopBridge {
  isDesktop: true;
  minimize: () => void;
  toggleMaximize: () => void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
  onMaximizedChange: (callback: (maximized: boolean) => void) => () => void;
}

export function desktopBridge(): OpenFrameDesktopBridge | null {
  const bridge = (window as unknown as { openframeDesktop?: OpenFrameDesktopBridge }).openframeDesktop;
  return bridge?.isDesktop ? bridge : null;
}

export const isDesktopApp = (): boolean => desktopBridge() !== null;
