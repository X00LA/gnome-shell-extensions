/*
 * SPDX-FileCopyrightText: 2026 Florian Müllner <fmuellner@gnome.org>
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Gio from 'gi://Gio';

export class CpuInfo {
    #user; #nice; #sys; #idle;

    constructor() {
        const contents = loadProcFile('stat');

        const sysCpu = contents.slice('cpu '.length, contents.indexOf('\n'));
        const stats = sysCpu.trim().split(' ');

        [this.#user, this.#nice, this.#sys, this.#idle] = stats.map(v => parseInt(v));
    }

    get user() {
        return this.#user;
    }

    get nice() {
        return this.#nice;
    }

    get sys() {
        return this.#sys;
    }

    get idle() {
        return this.#idle;
    }

    get total() {
        return this.user + this.nice + this.sys + this.idle;
    }
}

export class MemInfo {
    #info;

    constructor() {
        const contents = loadProcFile('meminfo');
        this.#info = parseMemInfo(contents);
    }

    get total() {
        return this.#info.get('MemTotal');
    }

    get free() {
        return this.#info.get('MemFree');
    }

    get used() {
        return this.total - this.free;
    }

    get shared() {
        return this.#info.get('Shmem');
    }

    get buffer() {
        return this.#info.get('Buffers');
    }

    get cached() {
        return this.#info.get('Cached') + this.#info.get('Slab');
    }

    get user() {
        return this.total - this.#info.get('MemAvailable');
    }
}

export class SwapInfo {
    #info;

    constructor() {
        const contents = loadProcFile('meminfo');
        this.#info = parseMemInfo(contents);
    }

    get total() {
        return this.#info.get('SwapTotal');
    }

    get free() {
        return this.#info.get('SwapFree');
    }

    get used() {
        return this.total - this.free;
    }
}

class NetloadInfo {
    #iface; #rxBytes; #txBytes;

    constructor(iface) {
        this.#iface = iface.get_basename();

        const rx = iface.resolve_relative_path('statistics/rx_bytes');
        this.#rxBytes = this.#loadBytes(rx);

        const tx = iface.resolve_relative_path('statistics/tx_bytes');
        this.#txBytes = this.#loadBytes(tx);
    }

    get interfaceName() {
        return this.#iface;
    }

    get bytesReceived() {
        return this.#rxBytes;
    }

    get bytesSent() {
        return this.#txBytes;
    }

    get bytesTotal() {
        return this.bytesReceived + this.bytesSent;
    }

    #loadBytes(f) {
        const [, contents] = f.load_contents(null);
        const bytes = new TextDecoder().decode(contents);
        return parseInt(bytes);
    }
}

export function *getNetloadInfos() {
    const netDir = Gio.File.new_for_path('/sys/class/net');

    for (const info of netDir.enumerate_children('standard::name', 0, null)) {
        const devName = info.get_name();

        if (devName.startsWith('lo'))
            continue; // skip loopback

        const dev = netDir.get_child(devName);
        yield new NetloadInfo(dev);
    }
}

function loadProcFile(name) {
    const f = Gio.File.new_for_path(`/proc/${name}`);
    const [, contents] = f.load_contents(null);
    return new TextDecoder().decode(contents).trim();
}

function parseMemInfo(str) {
    const info = new Map();

    for (const line of str.split('\n')) {
        const [key, val] = line.split(':').map(s => s.trim());

        let factor = 1;
        if (val.endsWith('kB'))
            factor = 1024;
        else if (val.endsWith('MB'))
            factor = 1024 * 1024;

        info.set(key, parseInt(val) * factor);
    }

    return info;
}
