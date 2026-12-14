# Proposal: arrange the Wizard taskbar

Tracking issue: #695. Asked by Lau on 2026-12-14. Approved on 2026-12-14.

Proposal with a live demo: https://claude.ai/artifact/GtUrjhP4cnPxDxqFyunLM8

## Problem

The taskbar lists every page you opened, in the order you opened it. You can't change the order, and the only way to take a page off is the X on its window.

## Existing work to reuse

| Pattern | What we reuse |
| --- | --- |
| Windows taskbar | Drag to reorder, right-click menu, Start stays fixed |
| macOS Dock | Drag to reorder, Finder always first |
| Browser tabs | Drag to reorder, middle-click closes |
| WCAG 2.5.7 Dragging movements | Every drag has a menu and key alternative |

## Options

1. **Drag, right-click menu and keys** on the taskbar itself. Familiar and close to where you look.
2. **Taskbar list in Settings** with up and down arrows. Easy, but far from the taskbar.
3. **Pinned buttons** that stay when closed. More rules; can come later on top of option 1.

## Recommendation

Option 1. Drag a button onto another to move it there, or focus it and press Alt+Left or Alt+Right. Right-click gives Move left, Move right and Remove from taskbar; Delete and middle-click remove too. Desktop stays first and can't be moved or removed.

## Decisions

- Remove means close: the page comes back when you open it again.
- Ctrl+1 to Ctrl+9 keep following the Desktop icons.
- When Workbench is not on the taskbar, Desktop flashes on a wait.
- The order is saved with the open pages, under the same key, so today's taskbar loads as it is.
- No pinned buttons and no moving Desktop icons for now.

## Plan

1. #696: `taskbar.ts`, `move`, drag and Alt+arrows.
2. #697: right-click menu, Delete, middle-click, Desktop flashes.
3. #698: docs and feature map.
