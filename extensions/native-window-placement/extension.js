// SPDX-FileCopyrightText: 2011 Giovanni Campagna <gcampagna@src.gnome.org>
// SPDX-FileCopyrightText: 2011 Stefano Facchini <stefano.facchini@gmail.com>
// SPDX-FileCopyrightText: 2011 Wepmaschda <wepmaschda@gmx.de>
// SPDX-FileCopyrightText: 2015 Florian Müllner <fmuellner@gnome.org>
// SPDX-FileCopyrightText: 2024 Marko Bakšić <markonius@pm.me>
//
// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';

import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WindowPreview} from 'resource:///org/gnome/shell/ui/windowPreview.js';
import * as Workspace from 'resource:///org/gnome/shell/ui/workspace.js';

const WINDOW_PLACEMENT_NATURAL_GAPS = 50; // Target gap between windows. In practice, gap will be smaller.
const WINDOW_PLACEMENT_NATURAL_PRECISION = 0.2; // Lower number is more precise. If too high, windows will swap places randomly.
const WINDOW_PLACEMENT_NATURAL_ASPECT_RATIO_POWER = 2; // How hard to try to arrange windows with respect to the screen's aspect ratio.
const WINDOW_PLACEMENT_NATURAL_MAX_ITERATIONS = 500; // Safety limit for preventing an endless loop.

class Rect {
    constructor(x, y, width, height) {
        [this.x, this.y, this.width, this.height] = [x, y, width, height];
    }

    // Compute in which direction and how far this rect should be moved to completely dodge another rect.
    // `aspectRatio` > 1 favors horizontal dodging, while `aspectRatio` < 1 favors vertical dodging.
    getDodgeTarget(other, aspectRatio) {
        const x2 = this.x + this.width;
        const otherX2 = other.x + other.width;
        const leftDodge = x2 - other.x + WINDOW_PLACEMENT_NATURAL_GAPS;
        const rightDodge = otherX2 - this.x + WINDOW_PLACEMENT_NATURAL_GAPS;
        let horizontalDodge;
        if (leftDodge > WINDOW_PLACEMENT_NATURAL_GAPS / 2 && rightDodge > WINDOW_PLACEMENT_NATURAL_GAPS / 2)
            horizontalDodge = leftDodge < rightDodge ? -leftDodge : rightDodge;

        const y2 = this.y + this.height;
        const otherY2 = other.y + other.height;
        const upDodge = y2 - other.y + WINDOW_PLACEMENT_NATURAL_GAPS;
        const downDodge = otherY2 - this.y + WINDOW_PLACEMENT_NATURAL_GAPS;
        let verticalDodge;
        if (upDodge > WINDOW_PLACEMENT_NATURAL_GAPS / 2 && downDodge > WINDOW_PLACEMENT_NATURAL_GAPS / 2)
            verticalDodge = upDodge < downDodge ? -upDodge : downDodge;

        if (!horizontalDodge || !verticalDodge)
            return {};

        return Math.abs(horizontalDodge / aspectRatio) < Math.abs(verticalDodge) ? {x: horizontalDodge} : {y: verticalDodge};
    }

    center() {
        return {
            x: this.x + this.width / 2,
            y: this.y + this.height / 2,
        };
    }
}

class NaturalLayoutStrategy extends Workspace.LayoutStrategy {
    constructor(params, settings) {
        super(params);
        this._settings = settings;
    }

    computeLayout(windows, _params) {
        return {
            windows,
        };
    }

    /*
     * Returns clones with matching target coordinates and scales to arrange windows in a natural way that no overlap exists and relative window size is preserved.
     */
    computeWindowSlots(layout, area) {
        // `area` changes from frame to frame.
        // This makes its aspect ratio inconsistent, which makes the positioning algorithm unstable.
        // Here we rely on the monitor's dimensions, and only later scale to fit the `area`.
        const areaRect = new Rect(0, 0, this._monitor.width, this._monitor.height);
        const aspectRatio = areaRect.width / areaRect.height;

        const clones = layout.windows;
        const rects = [];
        for (let i = 0; i < clones.length; i++) {
            const rect = clones[i].boundingBox;
            rects[i] = new Rect(rect.x, rect.y, rect.width, rect.height);
        }

        let boundingRect; // Bounding rect of all windows.
        let anyOverlap = true;
        for (let safety = 0; anyOverlap && safety < WINDOW_PLACEMENT_NATURAL_MAX_ITERATIONS; safety++) {
            anyOverlap = false;

            boundingRect = this.getBoundingRect(rects);

            const boundingAspectRatio = boundingRect.width / boundingRect.height;
            // Forces arrangement to respect display aspect ratio.
            const aspectRatioForce = Math.pow(aspectRatio / boundingAspectRatio, WINDOW_PLACEMENT_NATURAL_ASPECT_RATIO_POWER);

            // For each window...
            for (let i = 0; i < rects.length; i++) {
                const targetRect = rects[i];

                // ...check for overlap with every other window.
                for (let j = 0; j < rects.length; j++) {
                    if (i === j)
                        continue;

                    const testRect = rects[j];

                    // Windows dodge each other according to defined "forces".
                    const dodgeTarget = targetRect.getDodgeTarget(testRect, aspectRatioForce);
                    if (dodgeTarget.x) {
                        anyOverlap = true;
                        targetRect.x += dodgeTarget.x * WINDOW_PLACEMENT_NATURAL_PRECISION;
                        testRect.x -= dodgeTarget.x * WINDOW_PLACEMENT_NATURAL_PRECISION;
                    } else if (dodgeTarget.y) {
                        anyOverlap = true;
                        targetRect.y += dodgeTarget.y * WINDOW_PLACEMENT_NATURAL_PRECISION;
                        testRect.y -= dodgeTarget.y * WINDOW_PLACEMENT_NATURAL_PRECISION;
                    }
                }
            }
        }

        // Scale to `area`.
        const scale = Math.min(area.width / boundingRect.width, area.height / boundingRect.height);

        // Center on screen
        const diffX = area.width - boundingRect.width * scale;
        const diffY = area.height - boundingRect.height * scale;

        const results = [];
        for (let i = 0; i < rects.length; i++) {
            results.push([
                (rects[i].x - boundingRect.x) * scale + diffX / 2,
                (rects[i].y - boundingRect.y) * scale + diffY / 2,
                rects[i].width * scale,
                rects[i].height * scale,
                clones[i],
            ]);
        }
        return results;
    }

    getBoundingRect(rects) {
        let minX = Number.MAX_SAFE_INTEGER;
        let minY = Number.MAX_SAFE_INTEGER;
        let maxX = -1;
        let maxY = -1;

        for (const rect of rects) {
            minX = Math.min(minX, rect.x);
            minY = Math.min(minY, rect.y);
            maxX = Math.max(maxX, rect.x + rect.width);
            maxY = Math.max(maxY, rect.y + rect.height);
        }

        return new Rect(minX, minY, maxX - minX, maxY - minY);
    }
}

export default class NativeWindowPlacementExtension extends Extension {
    constructor(metadata) {
        super(metadata);

        this._injectionManager = new InjectionManager();
    }

    enable() {
        const settings = this.getSettings();

        const layoutProto = Workspace.WorkspaceLayout.prototype;
        const previewProto = WindowPreview.prototype;

        this._injectionManager.overrideMethod(layoutProto, '_createBestLayout', () => {
            /* eslint-disable no-invalid-this */
            return function () {
                this._layoutStrategy = new NaturalLayoutStrategy({
                    monitor: Main.layoutManager.monitors[this._monitorIndex],
                }, settings);
                return this._layoutStrategy.computeLayout(this._sortedWindows);
            };
            /* eslint-enable no-invalid-this */
        });

        // position window titles on top of windows in overlay
        this._injectionManager.overrideMethod(previewProto, '_init', originalMethod => {
            /* eslint-disable no-invalid-this */
            return function (...args) {
                originalMethod.call(this, ...args);

                if (!settings.get_boolean('window-captions-on-top'))
                    return;

                const alignConstraint = this._title.get_constraints().find(
                    c => c.align_axis && c.align_axis === Clutter.AlignAxis.Y_AXIS);
                alignConstraint.factor = 0;

                const bindConstraint = this._title.get_constraints().find(
                    c => c.coordinate && c.coordinate === Clutter.BindCoordinate.Y);
                bindConstraint.offset = 0;
            };
            /* eslint-enable no-invalid-this */
        });

        this._injectionManager.overrideMethod(previewProto, '_adjustOverlayOffsets', originalMethod => {
            /* eslint-disable no-invalid-this */
            return function (...args) {
                originalMethod.call(this, ...args);

                if (settings.get_boolean('window-captions-on-top'))
                    this._title.translation_y = -this._title.translation_y;
            };
            /* eslint-enable no-invalid-this */
        });
    }

    disable() {
        this._injectionManager.clear();
        global.stage.queue_relayout();
    }
}
