let active: { key: string; url: string } | undefined;
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg.channel !== 'tk-blob' || sender.id !== chrome.runtime.id || sender.tab) return;
  if (msg.action === 'make' && typeof msg.csv === 'string' && typeof msg.key === 'string') {
    if (active) URL.revokeObjectURL(active.url);
    const file = new File([msg.csv], msg.filename, { type: 'text/csv;charset=utf-8' });
    active = { key: msg.key, url: URL.createObjectURL(file) };
    respond({ url: active.url });
  } else if (msg.action === 'release') {
    if (active && (active.key === msg.key || active.url === msg.url)) {
      URL.revokeObjectURL(active.url);
      active = undefined;
    }
    respond({ idle: !active });
  }
});
