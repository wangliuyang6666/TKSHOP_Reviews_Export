let activeUrl: string | undefined;
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg.channel !== 'tk-blob' || sender.id !== chrome.runtime.id || sender.tab) return;
  if (activeUrl) URL.revokeObjectURL(activeUrl);
  activeUrl = undefined;
  if (msg.action === 'make' && typeof msg.csv === 'string') {
    activeUrl = URL.createObjectURL(
      new File([msg.csv], msg.filename, { type: 'text/csv;charset=utf-8' }),
    );
  }
  respond({ url: activeUrl });
});
