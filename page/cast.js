/** A Hub closes a receiver without media after about ten minutes; loading an image counts as media. */
const KEEP_ALIVE_MS = 9 * 60_000;
const FIRST_KEEP_ALIVE_MS = 5_000;

const isCastDevice = () => navigator.userAgent.includes('CrKey');

export function keepOnScreen() {
  if (!isCastDevice()) return;
  try {
    const { framework } = window.cast;
    const context = framework.CastReceiverContext.getInstance();
    const options = new framework.CastReceiverOptions();
    options.disableIdleTimeout = true;
    options.touchScreenOptimizedApp = true;
    options.uiConfig = new framework.ui.UiConfig();
    options.uiConfig.touchScreenOptimizedApp = true;
    context.start(options);

    const player = context.getPlayerManager();
    const keepAlive = () => {
      const request = new framework.messages.LoadRequestData();
      request.media = new framework.messages.MediaInformation();
      request.media.contentId = new URL('dot.png', document.baseURI).href;
      request.media.contentType = 'image/png';
      player.load(request).catch((err) => console.warn('Keep-alive mislukt', err));
    };
    setTimeout(keepAlive, FIRST_KEEP_ALIVE_MS);
    setInterval(keepAlive, KEEP_ALIVE_MS);
  } catch (err) {
    // The dashboard still works without the framework, only not for longer than ten minutes.
    console.warn('Cast-framework niet gestart', err);
  }
}
