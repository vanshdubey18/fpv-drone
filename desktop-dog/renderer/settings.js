(async () => {
  const api = window.dogApi;
  const $ = (id) => document.getElementById(id);
  if (!api) return;

  let cfg = await api.getConfig();

  const fmt = {
    size: (v) => `${Math.round(v * 100)}%`,
    activity: (v) => (v < 0.7 ? 'Lazy' : v < 1.2 ? 'Normal' : v < 1.6 ? 'Energetic' : 'Hyper'),
    sleep: (m) => (m < 1 ? `${Math.round(m * 60)} sec` : `${m} min`),
    floor: (v) => `${v > 0 ? '+' : ''}${v} px`,
  };

  function paint() {
    $('name').value = cfg.name;
    $('size').value = cfg.size;
    $('activity').value = cfg.activity;
    $('sleepMin').value = cfg.sleepAfterSec / 60;
    $('floorOffset').value = cfg.floorOffset;
    $('sounds').checked = !!cfg.sounds;
    $('startWithWindows').checked = !!cfg.startWithWindows;
    $('v-size').textContent = fmt.size(cfg.size);
    $('v-activity').textContent = fmt.activity(cfg.activity);
    $('v-sleep').textContent = fmt.sleep(cfg.sleepAfterSec / 60);
    $('v-floor').textContent = fmt.floor(cfg.floorOffset);
  }

  async function save(patch) {
    cfg = await api.setConfig(patch);
    paint();
  }

  $('name').addEventListener('input', (e) => save({ name: e.target.value.trim() || 'Buddy' }));
  $('size').addEventListener('input', (e) => save({ size: parseFloat(e.target.value) }));
  $('activity').addEventListener('input', (e) => save({ activity: parseFloat(e.target.value) }));
  $('sleepMin').addEventListener('input', (e) => save({ sleepAfterSec: Math.round(parseFloat(e.target.value) * 60) }));
  $('floorOffset').addEventListener('input', (e) => save({ floorOffset: parseInt(e.target.value, 10) }));
  $('sounds').addEventListener('change', (e) => save({ sounds: e.target.checked }));
  $('startWithWindows').addEventListener('change', (e) => save({ startWithWindows: e.target.checked }));
  document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => api.command(b.dataset.cmd)));
  $('open-sprites').addEventListener('click', () => api.openSpritesFolder());

  paint();
})();
