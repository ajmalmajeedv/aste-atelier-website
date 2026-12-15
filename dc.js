/* Small runtime that renders the Āste Atelier pages: {{holes}}, sc-for, sc-if, events and component state. */
(function () {
  'use strict';
  var inst = null, bindings = [], queued = false;

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (patch) {
    if (typeof patch === 'function') patch = patch(this.state, this.props);
    if (patch) Object.assign(this.state, patch);
    if (!queued) { queued = true; Promise.resolve().then(function () { queued = false; render(); }); }
  };
  DCLogic.prototype.forceUpdate = function () { render(); };
  window.DCLogic = DCLogic;

  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var SINGLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  var BOOL = { disabled: 1, checked: 1, selected: 1, hidden: 1, readonly: 1, required: 1, open: 1, multiple: 1 };

  function get(scope, path) {
    var parts = path.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }
  function str(v) { return v == null || v === false ? '' : String(v); }
  function fill(t, scope) { return t.replace(HOLE, function (_, p) { return str(get(scope, p)); }); }
  function key(v) { try { return JSON.stringify(v); } catch (e) { return String(Math.random()); } }

  function compile(root) {
    var out = [];
    walk(root, out);
    return out;
  }

  function walk(node, out) {
    var kids = Array.prototype.slice.call(node.childNodes);
    for (var i = 0; i < kids.length; i++) {
      var n = kids[i];
      if (n.nodeType === 3) {
        if (n.nodeValue.indexOf('{{') !== -1) out.push(textBinding(n));
      } else if (n.nodeType === 1) {
        var tag = n.tagName.toLowerCase();
        if (tag === 'sc-for') out.push(forBinding(n));
        else if (tag === 'sc-if') out.push(ifBinding(n));
        else { attrBindings(n, out); if (tag !== 'template') walk(n, out); }
      }
    }
  }

  function textBinding(n) {
    var t = n.nodeValue, last = null;
    return { update: function (s) { var v = fill(t, s); if (v !== last) { n.nodeValue = v; last = v; } } };
  }

  function attrBindings(el, out) {
    var attrs = Array.prototype.slice.call(el.attributes);
    attrs.forEach(function (a) {
      if (a.value.indexOf('{{') === -1) return;
      var name = a.name, t = a.value, m = t.match(SINGLE), last = {};
      if (/^on[a-z]+$/i.test(name)) {
        el.removeAttribute(name);
        var ev = name.slice(2).toLowerCase(), cur = null;
        el.addEventListener(ev === 'change' && el.type === 'range' ? 'input' : ev, function (e) { if (typeof cur === 'function') cur(e); });
        out.push({ update: function (s) { cur = m ? get(s, m[1]) : null; } });
        return;
      }
      el.removeAttribute(name);
      out.push({
        update: function (s) {
          if (m) {
            var v = get(s, m[1]);
            if (last.v === v && 'v' in last) return; last.v = v;
            if (BOOL[name]) { el[name] = !!v; if (v) el.setAttribute(name, ''); else el.removeAttribute(name); }
            else if (name === 'value') { if (el.value !== str(v)) el.value = str(v); el.setAttribute('value', str(v)); }
            else if (v == null || v === false) el.removeAttribute(name);
            else el.setAttribute(name, String(v));
          } else {
            var f = fill(t, s);
            if (last.v === f) return; last.v = f;
            el.setAttribute(name, f);
          }
        }
      });
    });
  }

  function forBinding(el) {
    var listT = el.getAttribute('list') || '', as = el.getAttribute('as') || 'item';
    var lm = listT.match(SINGLE);
    var tpl = el.ownerDocument.createDocumentFragment();
    while (el.firstChild) tpl.appendChild(el.firstChild);
    var anchor = document.createComment('sc-for');
    el.parentNode.replaceChild(anchor, el);
    var rows = [], lastKey = null;
    return {
      update: function (s) {
        var list = lm ? get(s, lm[1]) : null;
        if (!Array.isArray(list)) list = [];
        var k = key(list);
        if (k !== lastKey) {
          lastKey = k;
          rows.forEach(function (r) { r.nodes.forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); }); });
          rows = [];
          var frag = tpl.ownerDocument.createDocumentFragment();
          list.forEach(function (item, i) {
            var f = tpl.cloneNode(true), b = compile(f), nodes = Array.prototype.slice.call(f.childNodes);
            rows.push({ nodes: nodes, b: b });
            var cs = Object.create(s); cs[as] = item; cs.index = i;
            b.forEach(function (x) { x.update(cs); });
            frag.appendChild(f);
          });
          anchor.parentNode.insertBefore(frag, anchor.nextSibling);
        } else {
          rows.forEach(function (r, i) { var cs = Object.create(s); cs[as] = list[i]; cs.index = i; r.b.forEach(function (x) { x.update(cs); }); });
        }
      }
    };
  }

  function ifBinding(el) {
    var vt = el.getAttribute('value') || el.getAttribute('test') || '', vm = vt.match(SINGLE);
    var tpl = el.ownerDocument.createDocumentFragment();
    while (el.firstChild) tpl.appendChild(el.firstChild);
    var anchor = document.createComment('sc-if');
    el.parentNode.replaceChild(anchor, el);
    var shown = null, nodes = [], b = [];
    return {
      update: function (s) {
        var v = !!(vm ? get(s, vm[1]) : vt);
        if (v !== shown) {
          shown = v;
          nodes.forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
          nodes = []; b = [];
          if (v) { var f = tpl.cloneNode(true); b = compile(f); nodes = Array.prototype.slice.call(f.childNodes); b.forEach(function (x) { x.update(s); }); anchor.parentNode.insertBefore(f, anchor.nextSibling); }
        } else b.forEach(function (x) { x.update(s); });
      }
    };
  }

  function render() {
    if (!inst) return;
    var vals = inst.renderVals ? inst.renderVals() || {} : {};
    bindings.forEach(function (b) { b.update(vals); });
  }

  function mount() {
    var tpl = document.getElementById('dc-tpl'), root = document.getElementById('dc-root');
    var sc = document.querySelector('script[data-dc-script]');
    var props = {};
    try {
      var decl = JSON.parse(sc.getAttribute('data-props') || '{}');
      Object.keys(decl).forEach(function (k) { if (k[0] !== '$' && decl[k] && 'default' in decl[k]) props[k] = decl[k].default; });
    } catch (e) {}
    var Comp = new Function('DCLogic', sc.textContent + '\n;return Component;')(DCLogic);
    inst = new Comp(props);
    if (!inst.state) inst.state = {};
    var frag = tpl.content.cloneNode(true);
    bindings = compile(frag);
    render();
    root.appendChild(frag);
    if (inst.componentDidMount) inst.componentDidMount();
    window.addEventListener('pagehide', function () { if (inst.componentWillUnmount) inst.componentWillUnmount(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
