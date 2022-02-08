// -*- mode: js; js-indent-level: 4; indent-tabs-mode: nil -*-
/* exported init */
'use strict';

const { GObject, Shell } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;

const Deficiencies = [
    /* NONE */ [
        1,    0,    0,    0,
        0,    1,    0,    0,
        0,    0,    1,    0,
        0,    0,    0,    0,
    ],
    /* CONTRAST_LOSS */ [
        0.5,  0.0, 0.0, 0.25,
        0.0,  0.5, 0.0, 0.25,
        0.0,  0.0, 0.5, 0.25,
        0.0,  0.0, 0.0, 0.00,
    ],
    /* ACHROMATOPSIA */ [
        0.299, 0.587, 0.114, 0,
        0.299, 0.587, 0.114, 0,
        0.299, 0.587, 0.114, 0,
        0.000, 0.000, 0.000, 0,
    ],
    /* PROTANOPIA */ [
        +0.152286,  1.052583, -0.204868, 0,
        +0.114503,  0.786281,  0.099216, 0,
        -0.003882, -0.048116,  1.051998, 0,
        +0.000000,  0.000000,  0.000000, 0,
    ],
    /* DEUTERANOPIA */ [
        +0.367322, 0.860646, -0.227968, 0,
        +0.280085, 0.672501,  0.047413, 0,
        -0.011820, 0.042940,  0.968881, 0,
        +0.000000, 0.000000,  0.000000, 0,
    ],
    /* TRITANOPIA */ [
        +1.255528, -0.076749, -0.178779, 0,
        -0.078411,  0.930809,  0.147602, 0,
        +0.004733,  0.691367,  0.303900, 0,
        +0.000000,  0.000000,  0.000000, 0,
    ],
];

var ColorVisionDeficiencyEffect = GObject.registerClass({
}, class ColorVisionDeficiencyEffect extends Shell.GLSLEffect {
    _init(params) {
        super._init(params);
        this._matrixLocation = this.get_uniform_location('matrix');

        this.setKind(Deficiencies[0]);
    }

    setKind(kind) {
        this.set_uniform_matrix(this._matrixLocation, true, 4, kind);
        this.queue_repaint();
    }

    vfunc_build_pipeline() {
        const decl = `
            uniform mat4 matrix;               \n`;
        const src = `
            vec3 color = cogl_color_out.rgb;                 \n
            float alpha = cogl_color_out.a;                  \n
            color = (matrix * vec4(color / alpha, 1.0)).rgb; \n
            cogl_color_out = vec4(color * alpha, alpha);     \n`;

        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, decl, src, false);
    }
});

class Extension {
    constructor() {
        ExtensionUtils.initTranslations();

        this._windowLists = null;
    }

    enable() {
        this._cvdEffect = new ColorVisionDeficiencyEffect();
        global.stage.add_effect(this._cvdEffect);

        this._settings = ExtensionUtils.getSettings();
        this._kindChangedId = this._settings.connect(
            'changed::kind', this._updateKind.bind(this));

        this._updateKind();
    }

    disable() {
        this._settings.disconnect(this._kindChangedId);
        this._kindChangedId = 0;

        global.stage.remove_effect(this._cvdEffect);
        this._cvdEffect = null;
    }

    _updateKind() {
        const kind = this._settings.get_enum('kind');
        this._cvdEffect.set_enabled(kind !== 0 /* NONE */);
        this._cvdEffect.setKind(Deficiencies[kind]);
    }
}

/**
 * @returns {Extension} - the extension's state object
 */
function init() {
    return new Extension();
}
