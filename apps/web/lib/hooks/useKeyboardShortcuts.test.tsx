import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

const handlers = () => ({
  onToday: vi.fn(),
  onPrev: vi.fn(),
  onNext: vi.fn(),
  onChangeView: vi.fn(),
  onNewEvent: vi.fn(),
});

const press = (key: string, target: EventTarget = window) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('useKeyboardShortcuts', () => {
  it('runs a shortcut when nothing else has the keyboard', () => {
    const h = handlers();
    renderHook(() => useKeyboardShortcuts(h));
    press('w');
    press('c');
    expect(h.onChangeView).toHaveBeenCalledWith('week');
    expect(h.onNewEvent).toHaveBeenCalledTimes(1);
  });

  it('stays out of the way while typing in a field', () => {
    const h = handlers();
    renderHook(() => useKeyboardShortcuts(h));
    const input = document.createElement('input');
    document.body.appendChild(input);
    press('w', input);
    expect(h.onChangeView).not.toHaveBeenCalled();
  });

  it('does nothing behind an open modal, even when focus is on a button in it', () => {
    const h = handlers();
    renderHook(() => useKeyboardShortcuts(h));
    document.body.innerHTML =
      '<div role="dialog" aria-modal="true"><button id="tab">Event</button></div>';
    press('n', document.getElementById('tab')!);
    press('w', document.getElementById('tab')!);
    press('c');
    press('ArrowRight');
    expect(h.onNext).not.toHaveBeenCalled();
    expect(h.onChangeView).not.toHaveBeenCalled();
    expect(h.onNewEvent).not.toHaveBeenCalled();
  });

  it('works again once the modal is gone', () => {
    const h = handlers();
    renderHook(() => useKeyboardShortcuts(h));
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    press('t');
    expect(h.onToday).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    press('t');
    expect(h.onToday).toHaveBeenCalledTimes(1);
  });
});
