const settingsManager = new window.UnitConverter.SettingsManager();

document.addEventListener('DOMContentLoaded', () => {
  const elements = {
    siteToggle: document.getElementById('siteToggle'),
    siteRow: document.getElementById('siteRow'),
    siteHostname: document.getElementById('siteHostname'),
    globalToggle: document.getElementById('globalToggle'),
    siteStatus: document.getElementById('siteStatus'),
    goToSettingsBtn: document.getElementById('goToSettingsBtn')
  };

  let activeHostname = '';
  let isSiteToggleAvailable = false;
  let blockedSites = [];

  init().catch(error => {
    console.error('Quick settings initialization failed:', error);
    setStatus('Failed to load quick settings.', true);
  });

  // Red is reserved for failures and refused actions; block notes and hints stay neutral
  function setStatus(message, isError = false) {
    elements.siteStatus.textContent = message;
    elements.siteStatus.classList.toggle('error', isError);
  }

  function setSiteToggleDisabled(disabled) {
    elements.siteToggle.disabled = disabled;
    elements.siteRow.classList.toggle('is-disabled', disabled);
  }

  async function init() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabUrl = tab && tab.url ? tab.url : '';

    activeHostname = extractHostname(tabUrl);
    isSiteToggleAvailable = Boolean(activeHostname);

    elements.siteHostname.textContent = isSiteToggleAvailable ? activeHostname : 'Not available on this page';
    setSiteToggleDisabled(!isSiteToggleAvailable);

    const latest = await loadSettings();
    blockedSites = latest.blockedSites;
    renderState(latest.unitSettings);

    elements.globalToggle.addEventListener('change', async () => {
      const latest = await loadSettings();
      blockedSites = latest.blockedSites;
      const updated = {
        ...latest.unitSettings,
        enabledGlobally: elements.globalToggle.checked
      };

      await saveUnitSettings(updated);
      renderState(updated);
    });

    elements.siteToggle.addEventListener('change', async () => {
      if (!isSiteToggleAvailable || !activeHostname) {
        return;
      }

      const latest = await loadSettings();
      const siteOverrides = sanitizeSiteOverrides(latest.unitSettings.siteOverrides);
      let updatedBlockedSites = latest.blockedSites;

      if (elements.siteToggle.checked) {
        const parentBlock = updatedBlockedSites.find(site =>
          activeHostname !== site && activeHostname.endsWith(`.${site}`)
        );
        if (parentBlock) {
          elements.siteToggle.checked = false;
          setStatus(`Blocked ${parentBlock}; remove it in Settings.`, true);
          return;
        }
        updatedBlockedSites = updatedBlockedSites.filter(site => site !== activeHostname);
        delete siteOverrides[activeHostname];
      } else {
        if (!window.SiteBlocklist.isBlocked(activeHostname, updatedBlockedSites)) {
          updatedBlockedSites = [...updatedBlockedSites, activeHostname];
        }
        delete siteOverrides[activeHostname];
      }

      const updated = {
        ...latest.unitSettings,
        siteOverrides
      };

      try {
        await chrome.storage.sync.set({
          unitSettings: normalizeUnitSettings(updated),
          blockedSites: window.SiteBlocklist.normalizeList(updatedBlockedSites)
        });
        blockedSites = window.SiteBlocklist.normalizeList(updatedBlockedSites);
        renderState(updated);
      } catch (error) {
        blockedSites = latest.blockedSites;
        renderState(latest.unitSettings);
        setStatus('Could not update this website.', true);
      }
    });

    elements.goToSettingsBtn.addEventListener('click', async () => {
      await chrome.tabs.create({
        url: chrome.runtime.getURL('settings-page/settings.html')
      });
      window.close();
    });
  }

  function renderState(unitSettings) {
    const normalized = normalizeUnitSettings(unitSettings);

    elements.globalToggle.checked = normalized.enabledGlobally;

    if (isSiteToggleAvailable && activeHostname) {
      const blockingSite = blockedSites.find(site =>
        activeHostname === site || activeHostname.endsWith(`.${site}`)
      );
      const siteEnabled = !blockingSite && normalized.siteOverrides[activeHostname] !== false;
      elements.siteToggle.checked = siteEnabled;
      // The site switch has no effect while the extension is off everywhere, so lock it and say why
      setSiteToggleDisabled(!normalized.enabledGlobally);
      if (!normalized.enabledGlobally) {
        setStatus('Turn on globally to change this site.');
      } else {
        setStatus(blockingSite ? `Blocked ${blockingSite}` : '');
      }
    } else {
      elements.siteToggle.checked = false;
      setSiteToggleDisabled(true);
    }
  }
});

async function loadSettings() {
  const result = await chrome.storage.sync.get(['unitSettings', 'blockedSites']);
  return {
    unitSettings: normalizeUnitSettings(result.unitSettings || {}),
    blockedSites: window.SiteBlocklist.normalizeList(result.blockedSites)
  };
}

async function saveUnitSettings(unitSettings) {
  await chrome.storage.sync.set({ unitSettings: normalizeUnitSettings(unitSettings) });
}

function normalizeUnitSettings(unitSettings) {
  return settingsManager.resolveSettings(unitSettings || {});
}

function sanitizeSiteOverrides(siteOverrides) {
  if (!siteOverrides || typeof siteOverrides !== 'object' || Array.isArray(siteOverrides)) {
    return {};
  }

  return { ...siteOverrides };
}

function extractHostname(urlString) {
  if (!urlString) {
    return '';
  }

  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.hostname;
  } catch (error) {
    return '';
  }
}
