// #379：快捷键配置——逐命令列出键位，点击后捕获新按键并落 prefs.keymap（即时生效）。
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { useToast } from '../../components/toast/index.jsx';
import { Button } from '../../components/button/index.jsx';
import {
  KEYMAP_COMMANDS,
  bindingOfEvent,
  bindingTokens,
  defaultKeymap,
  resolveKeymap,
  setKeyCapture,
} from '../../modules/keymap.js';

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

export default function ShortcutsSection() {
  const app = useApp();
  const toast = useToast();
  const prefs = app.prefs;
  const patchPrefs = app.patchPrefs || (() => {});
  const keymap = useMemo(() => resolveKeymap(prefs?.keymap), [prefs?.keymap]);
  const defaults = useMemo(() => defaultKeymap(), []);
  const [capturing, setCapturing] = useState('');

  useEffect(() => {
    if (!capturing) return undefined;
    setKeyCapture(true);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setKeyCapture(false);
        setCapturing('');
        return;
      }
      if (MODIFIER_KEYS.has(e.key)) return;
      const combo = bindingOfEvent(e);
      if (!combo) {
        toast('请按 Ctrl/⌘ + 单个字符');
        return;
      }
      const dup = KEYMAP_COMMANDS.find((c) => c.id !== capturing && keymap[c.id] === combo);
      if (dup) {
        toast(`与「${dup.label}」冲突`);
        return;
      }
      patchPrefs({ keymap: { ...keymap, [capturing]: combo } });
      setKeyCapture(false);
      setCapturing('');
      toast('快捷键已更新');
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      setKeyCapture(false);
    };
  }, [capturing, keymap, patchPrefs, toast]);

  const resetOne = (id: string) => {
    const next = { ...keymap };
    delete next[id];
    patchPrefs({ keymap: next });
    toast('已恢复默认');
  };

  const customized = KEYMAP_COMMANDS.some((c) => keymap[c.id] !== c.def);

  return (
    <>
      <div className="setp-km-list">
        {KEYMAP_COMMANDS.map((c) => {
          const binding = keymap[c.id] || defaults[c.id] || '';
          const isCapturing = capturing === c.id;
          return (
            <div className="setp-km-row" key={c.id}>
              <span className="setp-km-label">{c.label}</span>
              <span className="setp-km-ctl">
                {isCapturing ? (
                  <span className="setp-km-hint">按下新键位…（Esc 取消）</span>
                ) : (
                  <button
                    type="button"
                    className="setp-km-keys"
                    title="点击修改快捷键"
                    aria-label={`修改「${c.label}」快捷键`}
                    onClick={() => {
                      setKeyCapture(true);
                      setCapturing(c.id);
                    }}
                  >
                    {bindingTokens(binding).map((t, i) => (
                      <kbd key={i}>{t}</kbd>
                    ))}
                  </button>
                )}
                {binding !== defaults[c.id] && !isCapturing && (
                  <button type="button" className="setp-km-reset" onClick={() => resetOne(c.id)}>
                    恢复默认
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {customized && (
        <div className="setp-km-foot">
          <Button variant="secondary" small onClick={() => { patchPrefs({ keymap: {} }); toast('已全部恢复默认'); }}>
            全部恢复默认
          </Button>
        </div>
      )}
    </>
  );
}
