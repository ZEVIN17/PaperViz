import React, { memo, useEffect, useRef, useState } from "react";
import {
  getDocument,
  GlobalWorkerOptions,
  PDFWorker,
  TextLayer,
} from "pdfjs-dist";
import "./pdf.css";
import { holdPageImages } from "./page-images";
import { highlightFind } from "./paper-find";
import { valueMark } from "./value-mark";
import { selectedText } from "./selection-pages";
import { mountLinks } from "./pdf-links";

const local = (p) => new URL(p, location.href).href;
GlobalWorkerOptions.workerSrc = local("pdf.worker.min.mjs");

// PDF.js keeps transport IDs distinct. An explicitly supplied worker survives
// loadingTask.destroy(), while each document still releases its own resources.
let shared;
window.addEventListener("pagehide", () => {
  shared?.destroy();
  shared = undefined;
});
export function prepareReader() {
  if (!shared || shared.destroyed) {
    const worker = new PDFWorker({ name: "PaperViz" });
    shared = worker;
    worker.promise.catch(() => {
      if (shared === worker) shared = undefined;
      worker.destroy();
    });
  }
}
export async function openPdf(data, password) {
  prepareReader();
  const task = getDocument({
    data,
    password,
    worker: shared,
    cMapUrl: local("cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: local("standard_fonts/"),
    wasmUrl: local("wasm/"),
    iccUrl: local("iccs/"),
    isEvalSupported: false,
    enableXfa: false,
  });
  try {
    return await task.promise;
  } catch (err) {
    await task.destroy().catch(() => {});
    throw err;
  }
}

import {readingLines, group, structure} from "./structure.js"
export {structure}

// Share text extraction between the visible page and the background index.
// Limit retained pages, and avoid making one document keep another alive.
const textCaches = new WeakMap();
function textData(pdf, p) {
  let cache = textCaches.get(pdf);
  if (!cache) textCaches.set(pdf, (cache = new Map()));
  if (cache.has(p.pageNumber)) return cache.get(p.pageNumber);
  const read = p.getTextContent().then((source) => {
    const v = p.getViewport({ scale: 1 }),
      { pageWidth, pageHeight, pageX, pageY } = v.rawDims;
    const lines = readingLines(
      source.items,
      pageWidth,
      pageHeight,
      pageX,
      pageY,
    );
    const blocks = group(lines, pageHeight).map((b) => ({
      ...b,
      x: b.x / pageWidth,
    }));
    // Reorder selectable spans too. Nothing is rasterized or redrawn as text.
    const items = lines.flatMap((l) => l.parts);
    const contiguous = lines.flatMap((line) =>
      line.parts.map((part, i) => {
        if (i === 0) return false;
        const prev = line.parts[i - 1];
        return (
          part.transform[4] - prev.transform[4] - prev.width <= line.h * 0.16
        );
      }),
    );
    return {
      source: { ...source, items },
      contiguous,
      data: {
        width: v.width,
        height: v.height,
        pdfBox: [...v.viewBox],
        pdfRotation: v.rotation,
        blocks,
        body: blocks.map((b) => b.text).join("\n"),
      },
    };
  });
  cache.set(p.pageNumber, read);
  read.catch(() => cache.delete(p.pageNumber));
  if (cache.size > 18) cache.delete(cache.keys().next().value);
  return read;
}
export async function extract(pdf, num) {
  return (await textData(pdf, await pdf.getPage(num))).data;
}
export async function readingGeometry(pdf,num){
  const page=await pdf.getPage(num)
  if(page.rotate)return []
  const {source,data:{width,height}}=await textData(pdf,page)
  const {pageX,pageY}=page.getViewport({scale:1}).rawDims
  return readingLines(source.items,width,height,pageX,pageY).map(l=>({
    text:l.text.trim(),x:l.x/width,y:(l.y-l.h)/height,w:(l.end-l.x)/width,bottom:l.y/height
  }))
}
export async function renderImage(pdf, num, scale = 1.8, rect, signal) {
  signal?.throwIfAborted();
  const p = await pdf.getPage(num);
  signal?.throwIfAborted();
  const v = p.getViewport({ scale }),
    c = document.createElement("canvas");
  c.width = Math.ceil(v.width);
  c.height = Math.ceil(v.height);
  const release = holdPageImages(pdf, p);
  let task;
  const cancel = () => task.cancel();
  try {
    task = p.render({ canvas: c, viewport: v });
    signal?.addEventListener("abort", cancel, { once: true });
    await task.promise;
    signal?.throwIfAborted();
  } catch (error) {
    freeCanvas(c);
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    release(signal?.aborted);
  }
  if (!rect) return c;
  let d = document.createElement("canvas");
  d.width = rect.w * c.width;
  d.height = rect.h * c.height;
  d.getContext("2d").drawImage(c, -rect.x * c.width, -rect.y * c.height);
  return d;
}
import { createRecognizer } from "./ocr.js"
const recognizer = createRecognizer({ local, renderImage, freeCanvas })
window.addEventListener("pagehide", recognizer.dispose)
export const ocr = recognizer.recognize

// A text layer lives as long as its page. Repainting for a different number
// of physical pixels must leave selection ranges, focus and highlights intact.
async function selectableText(pdf, p, viewport, session) {
  const { source, contiguous } = await textData(pdf, p);
  if (session.closed) return;
  const text = document.createElement("div");
  text.className = "textLayer";
  const layer = new TextLayer({ container: text, viewport, textContentSource: source });
  session.layer = layer;
  text.style.width = viewport.rawDims.pageWidth + "px";
  text.style.height = viewport.rawDims.pageHeight + "px";
  const turn = {
    90: "rotate(90deg) translateY(-100%)",
    180: "rotate(180deg) translate(-100%, -100%)",
    270: "rotate(270deg) translateX(-100%)",
  };
  if (turn[viewport.rotation]) text.style.transform = turn[viewport.rotation];
  await layer.render();
  if (session.closed) return;
  for (const [i, span] of layer.textDivs.entries())
    if (contiguous[i]) span.dataset.join = "1";
  return text;
}

function freeCanvas(canvas) {
  if (canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

// During a continuous scroll, retire a single back buffer per document.
// Reuse only identically sized targets. Pages never share live canvas contents.
const scratch = new WeakMap()
function retire(pdf,canvas){
  if(!canvas)return
  canvas.remove()
  const prior=scratch.get(pdf)
  if(prior) {clearTimeout(prior.timer);freeCanvas(prior.canvas)}
  if(canvas.width*canvas.height>4200000){scratch.delete(pdf);freeCanvas(canvas);return}
  const timer=setTimeout(()=>{scratch.delete(pdf);freeCanvas(canvas)},300)
  scratch.set(pdf,{canvas,timer})
}
function buffer(pdf,w,h){
  const prior=scratch.get(pdf)
  if(prior){
    clearTimeout(prior.timer)
    scratch.delete(pdf)
    if(prior.canvas.width===w&&prior.canvas.height===h){
      prior.canvas.getContext('2d').reset()
      return prior.canvas
    }
    freeCanvas(prior.canvas)
  }
  const el=document.createElement('canvas')
  el.width=w
  el.height=h
  return el
}
// Moving a window to a Retina display need not change its CSS dimensions.
const density = () => window.devicePixelRatio;
const listeners = new Set();
let densityMedia;
function watchDensity(notify) {
  listeners.add(notify);
  if (listeners.size === 1) listen();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      densityMedia?.removeEventListener("change", densityChanged);
      densityMedia = undefined;
    }
  };
}
function listen() {
  densityMedia = matchMedia(`(resolution: ${density()}dppx)`);
  densityMedia.addEventListener("change", densityChanged, { once: true });
}
function densityChanged() {
  if (listeners.size) listen();
  for (const fn of listeners) fn();
}

export const Page = memo(function Page({
  pdf,
  num,
  width,
  estimate,
  reveal,
  measured,
  marks = [],
  valueTarget,
  matches,
  selected,
  locateMatch,
  onBox,
  navigate,
  boxing = false,
}) {
  const host = useRef(null),
    numberMarker = useRef(null),
    active = useRef(null),
    [frame, paint] = useState(null),
    [error, fail] = useState(""),
    [box, setBox] = useState(null),
    start = useRef();

  // Match the actual display density. Allocation rounds up, never down. A
  // fixed 2100px minimum used to quadruple storage in a narrow split pane.
  const dpr = React.useSyncExternalStore(watchDensity, density);
  const physical = Math.ceil(width * dpr);
  const target = Math.min(4350, physical);
  const current = frame?.pdf === pdf && frame.num === num;
  const ready = current && frame.pixels >= physical;
  const size = current ? frame.size : [612, 792];
  // Publish the completed page and its dimensions in one layout pass.
  // A later zoom only swaps the canvas, never the live text nodes.
  React.useLayoutEffect(() => {
    if (current) {
      // Keep live selection ranges in the existing text layer. A directly
      // applied transform does not cascade through its positioned spans.
      frame.surface.style.transform = "scale(" + width / size[0] + ")";
      if (host.current.firstChild !== frame.surface) host.current.replaceChildren(frame.surface);
    }
    if (ready || error) reveal?.();
  }, [current, ready, error, frame?.surface, reveal, width, size[0]]);
  // A child layout effect runs before the parent attaches the PDF text
  // layer on a distant jump. Measure here, after publication, before paint.
  React.useLayoutEffect(() => {
    const marker = numberMarker.current;
    if (!marker) return;
    const rect = valueMark(host.current.parentElement, valueTarget, valueTarget.siblings);
    marker.hidden = !rect;
    if (rect) Object.assign(marker.style, rectStyle(rect));
  }, [valueTarget, ready, frame?.surface, width]);
  useEffect(() => {
    const session = { closed: false, pixels: 0 };
    active.current = session;
    // Both the canvas and text layer subscribe to a single page request.
    session.page = pdf.getPage(num);
    fail("");
    return () => {
      session.closed = true;
      session.layer?.cancel();
      session.surface?.remove();
      retire(pdf,session.canvas);
      session.releaseImages?.();
    };
  }, [pdf, num]);

  useEffect(() => {
    const session = active.current;
    let cancelled = false, task, next, timer;
    async function draw() {
      const p = await session.page;
      if (session.closed || cancelled) return;
      session.releaseImages ??= holdPageImages(pdf, p);
      const v = p.getViewport({ scale: 1 });
      measured?.(num, v.width, v.height);
      const cap = 4350 / Math.max(v.width, v.height);
      const scale = Math.min(cap, target / v.width);
      next = buffer(pdf,Math.ceil(v.width*scale), Math.ceil(v.height*scale));
      task = p.render({ canvas: next, viewport: p.getViewport({ scale }) });
      session.text ??= selectableText(pdf, p, v, session);
      const [, text] = await Promise.all([task.promise, session.text]);
      if (session.closed || cancelled) return;
      task = undefined;
      if (session.canvas) {
        session.canvas.replaceWith(next);
        retire(pdf,session.canvas);
      } else {
        const surface = document.createElement("div");
        surface.className = "surface";
        surface.style.cssText = "width:" + v.width + "px;height:" + v.height + "px;--total-scale-factor:1";
        surface.append(next, text);
        session.surface = surface;
        if(navigate) mountLinks(pdf,p,v,session,navigate).catch(()=>{});
      }
      session.canvas = next;
      session.pixels = scale === cap ? Infinity : next.width;
      next = undefined;
      paint({ pdf, num, pixels:session.pixels, size:[v.width,v.height], surface:session.surface });
      fail("");
    }
    const render = () => draw().catch(e => {
      if (!cancelled && !session.closed) fail(e.message);
      task?.cancel();
      freeCanvas(next);
    });
    if (session.pixels < target) render();
    // Reuse a sharper bitmap across rapid zoom, reclaiming excess storage
    // after the user has settled on a substantially smaller reading size.
    else if (session.canvas?.width > target * 1.16)
      timer = setTimeout(render, 700);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
      freeCanvas(next);
    };
  }, [pdf, num, target]);
  React.useLayoutEffect(() => {
    if (current && matches) return highlightFind(frame.surface, matches, selected, locateMatch);
  }, [matches, selected, locateMatch, current, frame?.surface]);
  const pos = (e) => {
    let r = e.currentTarget.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - r.x) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.y) / r.height)),
    ];
  };
  return (
    <div
      className="page"
      data-page={num}
      data-ready={ready}
      style={{
        width,
        height: current || !estimate ? (width * size[1]) / size[0] : estimate,
      }}
    >
      <div ref={host} />
      {error && <div role="alert">{error}</div>}
      <MarkLayer marks={marks} num={num} />
      {ready && valueTarget && <i ref={numberMarker} className="mark value-mark" aria-hidden="true" />}
      {boxing && (
        <div
          className="boxer"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = pos(e);
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const [x, y] = pos(e),
              [a, b] = start.current;
            setBox({
              x: Math.min(a, x),
              y: Math.min(b, y),
              w: Math.abs(x - a),
              h: Math.abs(y - b),
              page: num,
            });
          }}
          onPointerUp={() => {
            start.current = null;
            if (box?.w > 0.01 && box.h > 0.01) onBox(box);
            setBox(null);
          }}
        >
          {box && <i style={rectStyle(box)} />}
        </div>
      )}
    </div>
  );
});
// The reader replaces the marks array on edits. Index it once per version,
// and let the weak key release the index when a document is no longer in use.
const marksByPage = new WeakMap();
function pageMarks(marks, num) {
  let index = marksByPage.get(marks);
  if (!index) {
    index = new Map();
    for (const mark of marks) for (const rect of mark.rects || []) {
      if (!index.has(rect.page)) index.set(rect.page,[]);
      index.get(rect.page).push({ mark, rect });
    }
    marksByPage.set(marks, index);
  }
  return index.get(num);
}
// A selection, hover or a new mark normally changes just one page. Compare
// immutable rectangle references so siblings keep their already mounted layer.
const MarkLayer = memo(function MarkLayer({marks,num}) {
  return pageMarks(marks,num)?.map(({mark,rect},i)=>(
    <i
      className="mark"
      key={i}
      style={{
        ...rectStyle(rect),
        background: mark.underline ? "transparent" : mark.color,
        borderBottom: mark.underline ? "2px solid " + mark.color : null,
      }}
    />
  ));
}, (a,b) => {
  if (a.num !== b.num) return false
  if (a.marks === b.marks) return true
  const prev = pageMarks(a.marks, a.num)
  const next = pageMarks(b.marks, b.num)
  return prev === next || (!!prev && prev.length === next?.length &&
    prev.every(({ mark, rect }, i) => next[i].mark === mark && next[i].rect === rect))
});
function rectStyle(r) {
  return {
    position: "absolute",
    left: r.x * 100 + "%",
    top: r.y * 100 + "%",
    width: r.w * 100 + "%",
    height: r.h * 100 + "%",
  };
}
export function readSelection(container) {
  const s = getSelection();
  if (
    !s?.rangeCount ||
    s.isCollapsed ||
    !s.toString().trim() ||
    !container.contains(s.anchorNode) ||
    !container.contains(s.focusNode)
  )
    return;
  const range = s.getRangeAt(0),
    rects = [];
  const fragments = [];
  for (let p of container.querySelectorAll(".page")) {
    const b = p.getBoundingClientRect();
    if (!range.intersectsNode(p)) continue;
    for (const span of p.querySelectorAll(
      ".textLayer span:not(.markedContent)",
    )) {
      if (!range.intersectsNode(span) || !span.firstChild) continue;
      const r = document.createRange();
      r.selectNodeContents(span);
      if (span.contains(range.startContainer))
        r.setStart(range.startContainer, range.startOffset);
      if (span.contains(range.endContainer))
        r.setEnd(range.endContainer, range.endOffset);
      if (r.collapsed) continue;
      const previous = fragments.at(-1)?.text;
      const gap =
        !previous || span.dataset.join || /[\s\u3400-\u9fff-]$/.test(previous)
          ? ""
          : " ";
      fragments.push({ page: +p.dataset.page, text: gap + r.toString() });
      for (const a of r.getClientRects()) {
        if (a.width < 0.3 || !a.height) continue;
        rects.push({
          page: +p.dataset.page,
          x: (a.x - b.x) / b.width,
          y: (a.y - b.y) / b.height,
          w: a.width / b.width,
          h: a.height / b.height,
        });
      }
    }
  }
  if (!rects.length) return;
  const a = range.getBoundingClientRect();
  return {
    page: rects[0].page,
    rects,
    ...selectedText(fragments),
    left: a.left + a.width / 2,
    top: a.top,
  };
}
