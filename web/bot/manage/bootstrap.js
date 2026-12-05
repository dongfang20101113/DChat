(function () {
  var config = document.getElementById('botConfig');
  if (!config) return;
  window.__ROOM__ = config.dataset.room;
  window.__PAGE__ = config.dataset.page;
  document.documentElement.classList.add('room-mode');
  if (config.dataset.page === 'manage') document.documentElement.classList.add('room-manage');
  if (config.dataset.admin === 'true') document.documentElement.classList.add('room-admin');
})();
