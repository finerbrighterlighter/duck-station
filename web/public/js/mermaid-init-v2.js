/**
 * mermaid-init-v2.js — renders ```mermaid fences on posts whose HTML has a Mermaid block (or the stored flag).
 * Versioned name (crossover plan R6): Hugo served a different mermaid-init.js at the same address, and
 * browsers keep /js/* for an hour, so the new site never reuses the old name.
 *
 * Self-gates on `pre code.language-mermaid`; Mermaid is only imported from
 * jsDelivr (pinned major) when a diagram exists. Colours are read from the
 * page's computed styles (the page colour of <main> and its text, link colour) so the
 * diagrams follow the colour scheme (dark mode: docs/plans/done/2026-12-05-dark-mode.md),
 * and re-render when the OS scheme changes. <body> paints the top bar colour
 * (styles/base.css), so it is not the page colour.
 */

const fences = document.querySelectorAll("pre code.language-mermaid");
if (fences.length) {
  const MERMAID_URL = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  fences.forEach((code, i) => {
    const div = document.createElement("div");
    div.id = `mermaid-${i}`;
    div.className = "mermaid";
    div.dataset.mermaidSrc = code.textContent;
    code.parentElement.replaceWith(div);
  });

  function palette() {
    const bodyStyle = getComputedStyle(document.getElementById("main") || document.body);
    // the line colour: a link in the post text (navy in light mode, light in dark mode; the head
    // above the text is a yellow block whose links stay navy), else the text colour
    const link = document.querySelector(".prose a");
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()
      || (link ? getComputedStyle(link).color : bodyStyle.color);
    return {
      background: bodyStyle.backgroundColor,
      primaryColor: bodyStyle.backgroundColor,
      primaryBorderColor: bodyStyle.color,
      primaryTextColor: bodyStyle.color,
      lineColor: accent,
      edgeLabelBackground: bodyStyle.backgroundColor,
      fontFamily: bodyStyle.fontFamily,
      fontSize: bodyStyle.fontSize,
      // xychart derives its bar colours from primaryColor, which is the page
      // background here, so bars would vanish without an explicit palette
      xyChart: {
        backgroundColor: bodyStyle.backgroundColor,
        titleColor: bodyStyle.color,
        xAxisLabelColor: bodyStyle.color,
        xAxisTitleColor: bodyStyle.color,
        xAxisTickColor: bodyStyle.color,
        xAxisLineColor: bodyStyle.color,
        yAxisLabelColor: bodyStyle.color,
        yAxisTitleColor: bodyStyle.color,
        yAxisTickColor: bodyStyle.color,
        yAxisLineColor: bodyStyle.color,
        plotColorPalette: accent,
      },
    };
  }

  async function renderAll(mermaid) {
    mermaid.initialize({ startOnLoad: false, theme: "base", themeVariables: palette() });
    for (const el of document.querySelectorAll("[data-mermaid-src]")) {
      try {
        const { svg } = await mermaid.render(`${el.id}-svg`, el.dataset.mermaidSrc);
        el.innerHTML = svg;
      } catch (err) {
        console.debug("mermaid-init: render failed", el.id, err);
      }
    }
  }

  import(MERMAID_URL)
    .then((mod) => {
      const mermaid = mod.default;
      renderAll(mermaid);
      window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => renderAll(mermaid));
    })
    .catch((err) => console.debug("mermaid-init: import failed", err));
}
