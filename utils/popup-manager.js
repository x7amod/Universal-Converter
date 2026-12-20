// Global namespace for popup manager
window.UnitConverter = window.UnitConverter || {};

window.UnitConverter.PopupManager = class {
  constructor() {
    this.activePopup = null;
    this.suppressNextOutsideClick = false;
    
    // Bind to this instance for the event listener
    this.handleGlobalClick = this.handleGlobalClick.bind(this);
    this.handleKeydown = this.handleKeydown.bind(this);
    
    // Add one global event listener to dismiss the popup when clicking outside it
    document.addEventListener('click', this.handleGlobalClick);
    document.addEventListener('keydown', this.handleKeydown);
  }

  handleKeydown(event) {
    if (event.key === 'Escape' && this.activePopup) {
      this.removePopup();
    }
  }

  // Inline SVG renders the same on every OS; text glyphs like ➜ and ⚠ fall back to system or emoji fonts
  createIcon(pathData, viewBox = '0 0 16 16') {
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    pathData.forEach(d => {
      const path = document.createElementNS(svgNamespace, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });
    return svg;
  }

  handleGlobalClick(event) {
    if (this.suppressNextOutsideClick) {
      this.suppressNextOutsideClick = false;
      return;
    }

    if (this.activePopup && !this.activePopup.contains(event.target)) {
      this.removePopup();
    }
  }

  suppressGestureClickOnce() {
    this.suppressNextOutsideClick = true;
  }

  buildPopupNode(conversions) {
    const content = document.createElement('div');
    content.className = 'unit-converter-content';

    const results = document.createElement('div');
    results.className = 'unit-converter-results';

    conversions.forEach(conv => {
      const item = document.createElement('div');
      item.className = 'unit-converter-item';

      const original = document.createElement('div');
      original.className = 'original';
      original.textContent = conv.original;
      item.appendChild(original);

      const arrow = document.createElement('div');
      arrow.className = 'arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.appendChild(this.createIcon(['M3.5 10h12', 'M10.75 4.75 16 10l-5.25 5.25'], '0 0 20 20'));
      item.appendChild(arrow);

      const converted = document.createElement('div');
      converted.className = 'converted';
      converted.textContent = conv.converted;

      if (conv.usedFallback) {
        const warningText = 'Currency rate may be up to 24 hours old';
        const fallbackWarning = document.createElement('span');
        fallbackWarning.className = 'fallback-warning';
        // Focusable so keyboard users can open the tooltip; the label carries the text for screen readers
        fallbackWarning.tabIndex = 0;
        fallbackWarning.setAttribute('role', 'img');
        fallbackWarning.setAttribute('aria-label', warningText);

        const warningIcon = document.createElement('span');
        warningIcon.className = 'warning-icon';
        warningIcon.appendChild(this.createIcon(['M8 1.75 15 14.25H1Z', 'M8 6.25v3.5', 'M8 11.9v.1']));
        fallbackWarning.appendChild(warningIcon);

        const warningTooltip = document.createElement('span');
        warningTooltip.className = 'warning-tooltip';
        warningTooltip.setAttribute('aria-hidden', 'true');
        warningTooltip.textContent = warningText;
        fallbackWarning.appendChild(warningTooltip);

        converted.appendChild(document.createTextNode(' '));
        converted.appendChild(fallbackWarning);
      }

      item.appendChild(converted);
      results.appendChild(item);
    });

    content.appendChild(results);
    return content;
  }

  showPopup(contentNode, x, y) {
    // Remove any existing popup first
    this.removePopup();

    // Create a DOM element for the popup
    const popup = document.createElement('div');
    popup.className = 'unit-converter-popup';
    // Announce the result to screen readers without moving focus away from the page
    popup.setAttribute('role', 'status');
    popup.style.position = 'absolute';
    popup.style.left = x + 'px';
    popup.style.top = y + 'px';
    
    // Prevent clicks inside the popup from bubbling up and closing it
    popup.addEventListener('click', (e) => e.stopPropagation());

    // Append the provided content
    if (contentNode instanceof HTMLElement || contentNode instanceof DocumentFragment) {
      popup.appendChild(contentNode);
    } else {
      popup.textContent = contentNode;
    }

    // Append to document.body
    document.body.appendChild(popup);

    // Store direct reference
    this.activePopup = popup;
  }

  removePopup() {
    if (this.activePopup) {
      this.activePopup.remove();
      this.activePopup = null;
    }
  }
};

