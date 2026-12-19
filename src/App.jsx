import { useEffect, useState } from 'react';

/**
 * React/Vite host for the approved PartFinder Workshop interface.
 * The original workflow is mounted from public/partfinder-workshop.html so its
 * existing station logic, Three.js mascot, scroll-bearing animation and local
 * profile/order storage remain intact while the project gains a Vite build.
 */
export default function App() {
  const [status, setStatus] = useState('Loading workshop…');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const addedHeadNodes = [];
    const addedBodyNodes = [];

    const loadScript = (source) => new Promise((resolve, reject) => {
      const script = document.createElement('script');
      for (const attr of source.attributes) script.setAttribute(attr.name, attr.value);
      if (source.src) {
        script.src = source.src;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Could not load ${source.src}`));
      } else {
        script.textContent = source.textContent;
        resolve();
      }
      document.body.appendChild(script);
      addedBodyNodes.push(script);
    });

    async function mountWorkshop() {
      try {
        const response = await fetch('/partfinder-workshop.html');
        if (!response.ok) throw new Error('The PartFinder interface file could not be loaded.');
        const source = new DOMParser().parseFromString(await response.text(), 'text/html');
        document.title = source.title || 'PartFinder — Industrial Procurement';

        // Load styles and dependencies from the original page in document order.
        for (const node of [...source.head.children]) {
          if (['TITLE', 'META'].includes(node.tagName)) continue;
          if (node.tagName === 'SCRIPT') {
            await loadScript(node);
            continue;
          }
          const clone = document.importNode(node, true);
          document.head.appendChild(clone);
          addedHeadNodes.push(clone);
        }

        const host = document.getElementById('partfinder-legacy-root');
        if (!host || cancelled) return;
        host.innerHTML = source.body.innerHTML.replace(/<script[\s\S]*?<\/script>/gi, '');

        // Run the original page scripts after all referenced elements exist.
        for (const script of source.body.querySelectorAll('script')) {
          if (cancelled) return;
          await loadScript(script);
        }
        if (!cancelled) setStatus('Workshop ready');
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Something went wrong while loading PartFinder.');
          setStatus('Unable to load workshop');
        }
      }
    }

    mountWorkshop();
    return () => {
      cancelled = true;
      addedBodyNodes.reverse().forEach((node) => node.remove());
      addedHeadNodes.reverse().forEach((node) => node.remove());
    };
  }, []);

  return (
    <div className="partfinder-app">
      <div className="app-status" aria-live="polite">{status}</div>
      {error && <div className="app-error" role="alert">{error}</div>}
      <div id="partfinder-legacy-root" />
    </div>
  );
}
