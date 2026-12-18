'use strict';
/*
 * Castle Attack. Raiders follow one curving path to the keep.
 * Drag the hero. He fires on his own. Towers you buy fire on their own.
 * A raider who reaches the gate hurts the keep.
 */
var GUIDE = [
    { x: 1420, y: 210 },
    { x: 1180, y: 168 },
    { x: 960, y: 340 },
    { x: 760, y: 190 },
    { x: 540, y: 410 },
    { x: 360, y: 230 },
    { x: 230, y: 390 },
    { x: 168, y: 352 }
];

function catmull(p0, p1, p2, p3, t) {
    var t2 = t * t;
    var t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function samplePath() {
    var pts = [];
    var i;
    var s;
    var steps = 18;
    for (i = 0; i < GUIDE.length - 1; i++) {
        var p0 = GUIDE[Math.max(0, i - 1)];
        var p1 = GUIDE[i];
        var p2 = GUIDE[i + 1];
        var p3 = GUIDE[Math.min(GUIDE.length - 1, i + 2)];
        for (s = 0; s < steps; s++) {
            var t = s / steps;
            pts.push({
                x: catmull(p0.x, p1.x, p2.x, p3.x, t),
                y: catmull(p0.y, p1.y, p2.y, p3.y, t)
            });
        }
    }
    var end = GUIDE[GUIDE.length - 1];
    pts.push({ x: end.x, y: end.y });
    return pts;
}

var PATH = samplePath();
var HERO_RANGE = 250;
var ENEMY_RANGE = 200;
var BOSS_RANGE = 360;
var DEFENSE_REACH = 0.25;
var ARROW_SPEED = 0.62;

var ARCHER_COST = [14, 44, 84];
var WALL_COST = [12, 36, 68];
var BALLISTA_COST = [28, 60];

var REWARDS = {
    swift: { id: 'swift', name: 'Swift Draw', detail: 'Shoot faster' },
    heavy: { id: 'heavy', name: 'Heavy Arrows', detail: 'Harder hits' },
    twin: { id: 'twin', name: 'Twin Shot', detail: 'Sometimes two' },
    pierce: { id: 'pierce', name: 'Pierce', detail: 'Deeper hit' },
    purse: { id: 'purse', name: 'Full Purse', detail: 'More gold' },
    drill: { id: 'drill', name: 'Drill', detail: 'Defenses faster' },
    mend: { id: 'mend', name: 'Mend Keep', detail: 'Repair 3' },
    chest: { id: 'chest', name: 'Coin Chest', detail: 'Take 8 gold' }
};

function buildRoute() {
    var segs = [];
    var total = 0;
    var i;
    for (i = 0; i < PATH.length - 1; i++) {
        var a = PATH[i];
        var b = PATH[i + 1];
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        var len = Math.sqrt(dx * dx + dy * dy);
        segs.push({ len: len, start: total });
        total += len;
    }
    return { segs: segs, length: total };
}

var ROUTE = buildRoute();

function beside(dist, side) {
    var back = dist - 16;
    var fore = dist + 16;
    if (back < 0) back = 0;
    if (fore > ROUTE.length) fore = ROUTE.length;
    var a = pointOnPath(back);
    var b = pointOnPath(fore);
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var p = pointOnPath(dist);
    return { x: p.x + (-dy / len) * side, y: p.y + (dx / len) * side, along: dist };
}

var PADS = [
    beside(ROUTE.length * 0.84, -94),
    beside(ROUTE.length * 0.68, 102),
    beside(ROUTE.length * 0.52, -98),
    beside(ROUTE.length * 0.36, 100),
    beside(ROUTE.length * 0.18, -96)
];
var OFFERS = [
    { kind: 'archer', x: 310, y: 188, w: 200, h: 300 },
    { kind: 'wall', x: 540, y: 188, w: 200, h: 300 },
    { kind: 'ballista', x: 770, y: 188, w: 200, h: 300 }
];
var UPGRADE_BOX = { x: 390, y: 188, w: 500, h: 300 };

function pointOnPath(dist) {
    if (dist < 0) dist = 0;
    if (dist > ROUTE.length) dist = ROUTE.length;
    var i;
    for (i = 0; i < ROUTE.segs.length; i++) {
        var seg = ROUTE.segs[i];
        var end = seg.start + seg.len;
        if (dist <= end || i === ROUTE.segs.length - 1) {
            var t = seg.len ? (dist - seg.start) / seg.len : 0;
            if (t < 0) t = 0;
            if (t > 1) t = 1;
            var a = PATH[i];
            var b = PATH[i + 1];
            return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        }
    }
    var last = PATH[PATH.length - 1];
    return { x: last.x, y: last.y };
}

function waveCount(wave) {
    var count = 4 + wave * 3;
    if (count > 22) count = 22;
    return count;
}

function wavePlan(wave) {
    var count = waveCount(wave);
    var plan = [];
    var i;
    for (i = 0; i < count; i++) {
        if (wave % 5 === 0 && i === count - 1) plan.push('boss');
        else if (wave >= 3 && i % 5 === 4) plan.push('brute');
        else if (wave >= 2 && i % 3 === 2) plan.push('runner');
        else plan.push('raider');
    }
    return plan;
}

function emptyBuilds() {
    var list = [];
    var i;
    for (i = 0; i < PADS.length; i++) list.push(null);
    return list;
}

function spawnGap(wave) {
    var gap = 1400 - (wave - 1) * 70;
    if (gap < 620) gap = 620;
    return gap;
}

function enemyStats(kind, wave) {
    if (kind === 'runner') {
        return { hp: 1 + Math.floor((wave - 1) / 3), speed: 0.28, gold: 2, bite: 1, radius: 18 };
    }
    if (kind === 'brute') {
        return { hp: 5 + wave, speed: 0.11, gold: 3, bite: 2, radius: 30 };
    }
    if (kind === 'boss') {
        return { hp: 14 + wave * 3, speed: 0.08, gold: 6, bite: 3, radius: 38 };
    }
    var hp = 2 + Math.floor((wave - 1) / 2);
    if (hp < 1) hp = 1;
    return { hp: hp, speed: 0.16, gold: 2, bite: 1, radius: 24 };
}

function createRun(random) {
    var state = {
        random: random || Math.random,
        phase: 'fight',
        wave: 1,
        plan: wavePlan(1),
        toSpawn: 0,
        spawnIn: 600,
        resting: false,
        clearWait: 0,
        keepHp: 10,
        keepMax: 10,
        gold: 0,
        xp: 0,
        level: 1,
        xpNext: 8,
        nextId: 1,
        damage: 1,
        fireGap: 380,
        cooldown: 0,
        archers: 0,
        walls: 0,
        ballistas: 0,
        builds: emptyBuilds(),
        buildAt: -1,
        ranks: { swift: 0, heavy: 0, twin: 0, pierce: 0, purse: 0, drill: 0 },
        enemies: [],
        arrows: [],
        coins: [],
        choices: [],
        note: 'Tap the box by the keep.',
        heroHp: 24,
        heroMax: 24,
        heroFlash: 0,
        bolts: [],
        heroX: 0,
        heroY: 0,
        landed: 0,
        hurt: 0,
        hitFlash: 0,
        armor: 0,
        shotCount: 0,
        kills: 0,
        cause: '',
        lostName: ''
    };
    state.toSpawn = state.plan.length;
    var start = beside(ROUTE.length * 0.42, 72);
    state.heroX = start.x;
    state.heroY = start.y;
    return state;
}

function speedScale(state) {
    var scale = 1 - 0.1 * state.walls;
    if (scale < 0.55) scale = 0.55;
    return scale;
}

function placeEnemy(enemy) {
    var pos = pointOnPath(enemy.travel);
    enemy.x = pos.x;
    enemy.y = pos.y;
}

function spawnEnemy(state, kind, travel) {
    var stats = enemyStats(kind, state.wave);
    if (travel === undefined || travel === null || travel < 0) travel = 0;
    if (travel > ROUTE.length) travel = ROUTE.length;
    var enemy = {
        id: state.nextId++,
        kind: kind,
        travel: travel,
        x: 0,
        y: 0,
        hp: stats.hp,
        maxHp: stats.hp,
        baseSpeed: stats.speed,
        gold: stats.gold,
        bite: stats.bite,
        radius: stats.radius,
        dead: false,
        shotCool: 800
    };
    placeEnemy(enemy);
    state.enemies.push(enemy);
    return enemy;
}

function coinValue(base, state) {
    if (state.ranks.purse <= 0) return base;
    return base + state.ranks.purse * Math.ceil(base / 2);
}

function dropCoin(state, enemy, homeX, homeY) {
    var count = 4;
    if (enemy.gold >= 6) count = 5;
    if (enemy.gold >= 12) count = 6;
    var pieces = [];
    var i;
    for (i = 0; i < count; i++) {
        var spread = i - (count - 1) / 2;
        pieces.push({
            x: enemy.x,
            y: enemy.y - 8,
            vx: spread * 0.24,
            vy: -0.28 - (i % 3) * 0.05,
            spin: i * 0.9,
            age: 0,
            done: false
        });
    }
    state.coins.push({
        id: state.nextId++,
        y: enemy.y,
        value: coinValue(enemy.gold, state),
        homeX: homeX,
        homeY: homeY,
        pieces: pieces
    });
}

function tickCoins(state, dt) {
    var keep = [];
    var i;
    for (i = 0; i < state.coins.length; i++) {
        var coin = state.coins[i];
        var p;
        for (p = 0; p < coin.pieces.length; p++) {
            var piece = coin.pieces[p];
            if (piece.done) continue;
            piece.age += dt;
            piece.spin += dt * 0.02;
            if (piece.age < 200) {
                piece.x += piece.vx * dt;
                piece.y += piece.vy * dt;
                piece.vy += 0.00055 * dt;
            } else {
                var ox = (p - (coin.pieces.length - 1) / 2) * 16;
                var tx = coin.homeX + ox;
                var ty = coin.homeY;
                var dx = tx - piece.x;
                var dy = ty - piece.y;
                var dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < 12) {
                    piece.x = tx;
                    piece.y = ty;
                    piece.done = true;
                } else {
                    var speed = piece.age > 520 ? 0.78 : 0.5;
                    var step = speed * dt;
                    if (step > dist) step = dist;
                    piece.x += dx / dist * step;
                    piece.y += dy / dist * step;
                }
            }
        }
        var allDone = true;
        var low = -9999;
        for (p = 0; p < coin.pieces.length; p++) {
            if (!coin.pieces[p].done) allDone = false;
            if (coin.pieces[p].y > low) low = coin.pieces[p].y;
        }
        coin.y = low;
        if (allDone) {
            state.gold += coin.value;
            state.landed += coin.value;
        } else {
            keep.push(coin);
        }
    }
    state.coins = keep;
}

function moveCoins(state, dt) {
    var left = dt;
    while (left > 0) {
        var slice = left > 32 ? 32 : left;
        tickCoins(state, slice);
        left -= slice;
    }
}

function aimVector(x0, y0, x1, y1) {
    var dx = x1 - x0;
    var dy = y1 - y0;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 1) {
        dx = 1;
        dy = 0;
        dist = 1;
    }
    return { x: dx / dist, y: dy / dist };
}

function shootBullet(state, x, y, dirX, dirY, damage, hits, origin) {
    state.arrows.push({
        id: state.nextId++,
        x: x,
        y: y,
        prevX: x,
        prevY: y,
        vx: dirX * ARROW_SPEED,
        vy: dirY * ARROW_SPEED,
        dirX: dirX,
        dirY: dirY,
        damage: damage,
        hits: hits,
        seen: {},
        spent: false,
        lodged: false,
        stuckId: 0,
        stickX: 0,
        stickY: 0,
        age: 0,
        flown: 0,
        maxDist: origin && origin.maxDist ? origin.maxDist : 0,
        origin: origin || { kind: 'hero' }
    });
    state.shotCount = (state.shotCount || 0) + 1;
}

function wantsTwin(state) {
    if (state.ranks.twin >= 2) return true;
    if (state.ranks.twin === 1 && state.random() < 0.45) return true;
    return false;
}

function rotateAim(dir, angle) {
    var c = Math.cos(angle);
    var s = Math.sin(angle);
    return { x: dir.x * c - dir.y * s, y: dir.x * s + dir.y * c };
}

function nearestEnemy(state, x, y, range) {
    var best = null;
    var bestD = range;
    var i;
    for (i = 0; i < state.enemies.length; i++) {
        var enemy = state.enemies[i];
        if (enemy.dead) continue;
        var dx = enemy.x - x;
        var dy = enemy.y - y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= bestD) {
            best = enemy;
            bestD = dist;
        }
    }
    return best;
}

function nearestOnReach(state, x, y, along, reach) {
    var best = null;
    var bestD = reach;
    var i;
    for (i = 0; i < state.enemies.length; i++) {
        var enemy = state.enemies[i];
        if (enemy.dead) continue;
        var gap = enemy.travel - along;
        if (gap < 0) gap = -gap;
        if (gap > reach) continue;
        var dx = enemy.x - x;
        var dy = enemy.y - y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= bestD) {
            best = enemy;
            bestD = dist;
        }
    }
    return best;
}

function fireAt(state, x, y, damage, hits, origin, twin) {
    var reach = origin && origin.range ? origin.range : HERO_RANGE;
    var target = origin && origin.along !== undefined
        ? nearestOnReach(state, x, y, origin.along, reach)
        : nearestEnemy(state, x, y, reach);
    if (!target) return false;
    var dir = aimVector(x, y, target.x, target.y);
    shootBullet(state, x, y - 16, dir.x, dir.y, damage, hits, origin);
    if (twin) {
        var turned = rotateAim(dir, 0.28);
        shootBullet(state, x, y - 16, turned.x, turned.y, damage, hits, origin);
    }
    return true;
}

function moveHero(state, x, y) {
    if (!state || state.phase !== 'fight') return false;
    if (x < 210) x = 210;
    if (x > 1180) x = 1180;
    if (y < 120) y = 120;
    if (y > 560) y = 560;
    state.heroX = x;
    state.heroY = y;
    return true;
}

function unlockLevel() {
    return 1;
}

function unlocked(state, kind) {
    return !!state && state.level >= unlockLevel(kind);
}

function price(state, kind) {
    if (!unlocked(state, kind)) return 0;
    var owned = state.archers;
    var table = ARCHER_COST;
    if (kind === 'wall') {
        owned = state.walls;
        table = WALL_COST;
    } else if (kind === 'ballista') {
        owned = state.ballistas;
        table = BALLISTA_COST;
    } else if (kind !== 'archer') {
        return 0;
    }
    if (owned >= table.length) return 0;
    return table[owned];
}

function grantHearts(state, amount) {
    state.keepMax += amount;
    state.keepHp += amount;
    if (state.keepHp > state.keepMax) state.keepHp = state.keepMax;
}

function padsOpen(level) {
    var n = 1 + Math.floor((level || 1) / 5);
    if (n < 1) n = 1;
    if (n > PADS.length) n = PADS.length;
    return n;
}

var TITLES = {
    archer: 'ARCHER TOWER',
    wall: 'STONE WALL',
    ballista: 'CANNON'
};
var BLURB = {
    archer: 'Shoots arrows on its own.',
    wall: 'Slows raiders and adds keep hearts.',
    ballista: 'Fires a heavy bolt.'
};
var NEXT_BLURB = {
    archer: 'Faster shots and more health.',
    wall: 'More hearts and a tougher wall.',
    ballista: 'Harder bolt and more health.'
};
var UPCOST = {
    archer: [58, 72],
    wall: [48, 64],
    ballista: [64, 80]
};
var BASE_HP = { archer: 8, wall: 14, ballista: 10 };

function firstEmpty(state) {
    var open = padsOpen(state.level);
    var i;
    for (i = 0; i < open; i++) {
        if (!state.builds[i]) return i;
    }
    return -1;
}

function place(state, index, kind) {
    if (!state || state.phase !== 'fight') return false;
    if (index < 0 || index >= padsOpen(state.level)) return false;
    if (state.builds[index]) return false;
    if (!unlocked(state, kind)) return false;
    var cost = price(state, kind);
    if (!cost || state.gold < cost) return false;
    state.gold -= cost;
    state.builds[index] = {
        kind: kind,
        cool: 0,
        level: 1,
        hp: BASE_HP[kind],
        maxHp: BASE_HP[kind]
    };
    if (kind === 'archer') state.archers += 1;
    if (kind === 'wall') {
        state.walls += 1;
        grantHearts(state, 2);
    }
    if (kind === 'ballista') state.ballistas += 1;
    state.buildAt = -1;
    return true;
}

function buy(state, kind) {
    return place(state, firstEmpty(state), kind);
}

function offerTitle(kind) {
    return TITLES[kind] || '';
}

function hpForLevel(kind, level) {
    var base = BASE_HP[kind] || 8;
    if (level < 1) level = 1;
    return base + (level - 1) * 6;
}

function upgradePrice(state, index) {
    if (!state || index < 0 || index >= state.builds.length) return 0;
    var built = state.builds[index];
    if (!built || built.level >= 3) return 0;
    var table = UPCOST[built.kind];
    if (!table) return 0;
    return table[built.level - 1] || 0;
}

function upgrade(state, index) {
    if (!state || state.phase !== 'fight') return false;
    var built = state.builds[index];
    var cost = upgradePrice(state, index);
    if (!built || !cost || state.gold < cost) return false;
    state.gold -= cost;
    built.level += 1;
    built.maxHp = hpForLevel(built.kind, built.level);
    built.hp = built.maxHp;
    if (built.kind === 'wall') grantHearts(state, 2);
    state.buildAt = -1;
    return true;
}

function offerText(state, kind) {
    var built = state && state.buildAt >= 0 ? state.builds[state.buildAt] : null;
    if (built && built.kind === kind) {
        if (built.level >= 3) return 'Level 3. Fully built.';
        return 'Level ' + (built.level + 1) + '. ' + NEXT_BLURB[kind];
    }
    if (built) return 'This box is already built.';
    return BLURB[kind] || '';
}

function padAt(state, x, y) {
    if (!state) return -1;
    var best = -1;
    var bestD = 9999;
    var open = padsOpen(state.level);
    var i;
    for (i = 0; i < open; i++) {
        var pad = PADS[i];
        var dx = x - pad.x;
        if (dx < 0) dx = -dx;
        var dy = y - (pad.y - 30);
        if (dy < 0) dy = -dy;
        if (dx > 56 || y < pad.y - 120 || y > pad.y + 42) continue;
        var dist = dx + dy;
        if (dist < bestD) {
            best = i;
            bestD = dist;
        }
    }
    return best;
}

function offerAt(x, y, state) {
    var built = state && state.buildAt >= 0 ? state.builds[state.buildAt] : null;
    if (built) {
        var panel = UPGRADE_BOX;
        if (x >= panel.x && x <= panel.x + panel.w && y >= panel.y && y <= panel.y + panel.h) return built.kind;
        return '';
    }
    var i;
    for (i = 0; i < OFFERS.length; i++) {
        var box = OFFERS[i];
        if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return box.kind;
    }
    return '';
}

function available(state) {
    var list = [];
    if (state.ranks.swift < 4) list.push(REWARDS.swift);
    if (state.ranks.heavy < 4) list.push(REWARDS.heavy);
    if (state.ranks.twin < 2) list.push(REWARDS.twin);
    if (state.ranks.pierce < 1) list.push(REWARDS.pierce);
    if (state.ranks.purse < 2) list.push(REWARDS.purse);
    if (state.ranks.drill < 3 && (state.archers > 0 || state.ballistas > 0)) list.push(REWARDS.drill);
    if (state.keepHp < state.keepMax) list.push(REWARDS.mend);
    list.push(REWARDS.chest);
    return list;
}

function pickChoices(state) {
    var pool = available(state);
    var i;
    for (i = pool.length - 1; i > 0; i--) {
        var j = Math.floor(state.random() * (i + 1));
        var tmp = pool[i];
        pool[i] = pool[j];
        pool[j] = tmp;
    }
    var choices = [];
    var seen = {};
    for (i = 0; i < pool.length && choices.length < 3; i++) {
        if (seen[pool[i].id]) continue;
        seen[pool[i].id] = true;
        choices.push(pool[i]);
    }
    while (choices.length < 3) choices.push(REWARDS.chest);
    return choices;
}

function pathClear(state) {
    var i;
    for (i = 0; i < state.enemies.length; i++) {
        if (!state.enemies[i].dead) return false;
    }
    return true;
}

function readyForLevel(state) {
    return state.xp >= state.xpNext && state.toSpawn <= 0 && pathClear(state);
}

function openLevel(state) {
    state.phase = 'level';
    state.choices = pickChoices(state);
    state.xp -= state.xpNext;
    if (state.xp < 0) state.xp = 0;
    state.level += 1;
    state.xpNext = 4 + state.level * 3;
    state.buildAt = -1;
    state.heroHp = state.heroMax;
    state.keepHp = state.keepMax;
    state.heroFlash = 0;
    if (padsOpen(state.level) > padsOpen(state.level - 1)) state.note = 'A new box is on the path.';
}

function applyReward(state, choice) {
    if (!choice) return;
    if (choice.id === 'swift') {
        state.fireGap = Math.max(150, Math.round(state.fireGap * 0.82));
        state.ranks.swift += 1;
    } else if (choice.id === 'heavy') {
        state.damage += 1;
        state.ranks.heavy += 1;
    } else if (choice.id === 'twin') {
        state.ranks.twin += 1;
    } else if (choice.id === 'pierce') {
        state.ranks.pierce += 1;
    } else if (choice.id === 'purse') {
        state.ranks.purse += 1;
    } else if (choice.id === 'drill') {
        state.ranks.drill += 1;
    } else if (choice.id === 'mend') {
        state.keepHp += 3;
        if (state.keepHp > state.keepMax) state.keepHp = state.keepMax;
    } else if (choice.id === 'chest') {
        state.gold += 8;
    }
}

function choose(state, index) {
    if (state.phase !== 'level') return false;
    if (index < 0 || index >= state.choices.length) return false;
    applyReward(state, state.choices[index]);
    state.choices = [];
    state.phase = 'fight';
    if (readyForLevel(state)) openLevel(state);
    return true;
}

function gapAfter(base, drill, floor) {
    var next = Math.round(base * (1 - 0.12 * drill));
    if (next < floor) next = floor;
    return next;
}

function homeOf(state, origin) {
    if (origin && PADS[origin.index] && (origin.kind === 'archer' || origin.kind === 'ballista')) {
        return PADS[origin.index];
    }
    return { x: state.heroX, y: state.heroY };
}

function killEnemy(state, enemy, origin) {
    if (enemy.dead) return;
    enemy.dead = true;
    enemy.hp = 0;
    var home = homeOf(state, origin);
    dropCoin(state, enemy, home.x, home.y);
    state.xp += 1;
    state.kills += 1;
}

function moveEnemies(state, dt) {
    var scale = speedScale(state);
    var i;
    for (i = 0; i < state.enemies.length; i++) {
        var enemy = state.enemies[i];
        if (enemy.dead) continue;
        enemy.travel += enemy.baseSpeed * scale * dt;
        placeEnemy(enemy);
        if (enemy.travel >= ROUTE.length - 6) {
            var bite = enemy.bite - (state.armor || 0);
            if (bite < 1) bite = 1;
            state.keepHp -= bite;
            state.hurt += bite;
            state.hitFlash = 420;
            enemy.dead = true;
            state.note = 'They hit the keep.';
            if (state.keepHp <= 0) {
                state.keepHp = 0;
                state.phase = 'dead';
                state.cause = 'keep';
                state.note = 'The keep fell on wave ' + state.wave + '.';
            }
        }
    }
}

function pointSegDist(px, py, x0, y0, x1, y1) {
    var dx = x1 - x0;
    var dy = y1 - y0;
    var len2 = dx * dx + dy * dy;
    var t = 0;
    if (len2 > 0) {
        t = ((px - x0) * dx + (py - y0) * dy) / len2;
        if (t < 0) t = 0;
        if (t > 1) t = 1;
    }
    var cx = x0 + dx * t;
    var cy = y0 + dy * t;
    var ex = px - cx;
    var ey = py - cy;
    return { dist: Math.sqrt(ex * ex + ey * ey), t: t };
}

function enemyById(state, id) {
    var i;
    for (i = 0; i < state.enemies.length; i++) {
        if (state.enemies[i].id === id) return state.enemies[i];
    }
    return null;
}

function followStuck(state, arrow) {
    var host = enemyById(state, arrow.stuckId);
    if (!host || host.dead) {
        arrow.spent = true;
        return;
    }
    arrow.x = host.x + arrow.stickX;
    arrow.y = host.y + arrow.stickY;
}

function lodgeArrow(arrow, enemy) {
    var dx = arrow.x - arrow.prevX;
    var dy = arrow.y - arrow.prevY;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    arrow.dirX = dx / len;
    arrow.dirY = dy / len;
    arrow.stickX = -arrow.dirX * 16;
    arrow.stickY = -arrow.dirY * 16;
    arrow.stuckId = enemy.id;
    arrow.lodged = true;
    arrow.hits = 0;
    arrow.vx = 0;
    arrow.vy = 0;
    arrow.x = enemy.x + arrow.stickX;
    arrow.y = enemy.y + arrow.stickY;
    if (enemy.dead) arrow.spent = true;
}

function moveArrows(state, dt) {
    var i;
    for (i = 0; i < state.arrows.length; i++) {
        var arrow = state.arrows[i];
        if (arrow.spent) continue;
        if (arrow.lodged) {
            followStuck(state, arrow);
            continue;
        }
        arrow.prevX = arrow.x;
        arrow.prevY = arrow.y;
        arrow.x += arrow.vx * dt;
        arrow.y += arrow.vy * dt;
        arrow.age += dt;
        var stepX = arrow.x - arrow.prevX;
        var stepY = arrow.y - arrow.prevY;
        arrow.flown += Math.sqrt(stepX * stepX + stepY * stepY);
        var hits = [];
        var n;
        for (n = 0; n < state.enemies.length; n++) {
            var enemy = state.enemies[n];
            if (enemy.dead || arrow.seen[enemy.id]) continue;
            var hit = pointSegDist(enemy.x, enemy.y, arrow.prevX, arrow.prevY, arrow.x, arrow.y);
            if (hit.dist <= enemy.radius + 16) hits.push({ enemy: enemy, t: hit.t });
        }
        hits.sort(function (a, b) { return a.t - b.t; });
        if (hits.length) {
            var target = hits[0].enemy;
            arrow.seen[target.id] = true;
            target.hp -= arrow.damage;
            if (target.hp <= 0) killEnemy(state, target, arrow.origin);
            lodgeArrow(arrow, target);
        } else if ((arrow.maxDist && arrow.flown >= arrow.maxDist) || arrow.x < -80 || arrow.x > 1360 || arrow.y < 20 || arrow.y > 700 || arrow.age > 1700) {
            arrow.spent = true;
        }
    }
}

function cleanup(state) {
    var enemies = [];
    var arrows = [];
    var i;
    for (i = 0; i < state.enemies.length; i++) {
        if (!state.enemies[i].dead) enemies.push(state.enemies[i]);
    }
    for (i = 0; i < state.arrows.length; i++) {
        if (!state.arrows[i].spent) arrows.push(state.arrows[i]);
    }
    state.enemies = enemies;
    state.arrows = arrows;
    var bolts = [];
    for (i = 0; i < state.bolts.length; i++) {
        if (!state.bolts[i].spent) bolts.push(state.bolts[i]);
    }
    state.bolts = bolts;
}

function shotDamage(base, state) {
    return base + (state.ranks.pierce || 0);
}

function heroFire(state) {
    if (state.cooldown > 0) return;
    var origin = { kind: 'hero', range: HERO_RANGE };
    var fired = fireAt(state, state.heroX, state.heroY, shotDamage(state.damage, state), 1, origin, wantsTwin(state));
    if (fired) state.cooldown = state.fireGap;
}

function hurtHero(state, amount) {
    state.heroHp -= amount;
    if (state.heroHp < 0) state.heroHp = 0;
    state.heroFlash = 280;
    if (state.heroHp <= 0) {
        state.phase = 'dead';
        state.cause = 'hero';
        state.note = 'Your hero fell. The keep still stands.';
    }
}

function buildName(kind) {
    if (kind === 'ballista') return 'cannon';
    if (kind === 'wall') return 'wall';
    return 'tower';
}

function removeBuild(state, index) {
    var built = state.builds[index];
    if (!built) return;
    var name = buildName(built.kind);
    state.lostName = name;
    state.note = 'The ' + name + ' was destroyed. Tap the box to rebuild.';
    if (built.kind === 'archer' && state.archers > 0) state.archers -= 1;
    if (built.kind === 'ballista' && state.ballistas > 0) state.ballistas -= 1;
    if (built.kind === 'wall') {
        if (state.walls > 0) state.walls -= 1;
        state.keepMax -= 2 * built.level;
        if (state.keepMax < 10) state.keepMax = 10;
        if (state.keepHp > state.keepMax) state.keepHp = state.keepMax;
    }
    state.builds[index] = null;
}

function hurtBuild(state, index, amount) {
    var built = state.builds[index];
    if (!built) return;
    built.hp -= amount;
    if (built.hp <= 0) removeBuild(state, index);
}

function enemyReach(kind) {
    if (kind === 'boss') return BOSS_RANGE;
    return ENEMY_RANGE;
}

function nearestTarget(state, enemy) {
    var best = null;
    var reach = enemyReach(enemy.kind);
    var dx = state.heroX - enemy.x;
    var dy = state.heroY - enemy.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (enemy.kind === 'boss' && state.heroHp > 0 && dist <= reach) {
        return { kind: 'hero' };
    }
    var bestD = reach;
    if (state.heroHp > 0 && dist <= bestD) {
        best = { kind: 'hero' };
        bestD = dist;
    }
    var open = padsOpen(state.level);
    var i;
    for (i = 0; i < open; i++) {
        var built = state.builds[i];
        if (!built || built.hp <= 0) continue;
        dx = PADS[i].x - enemy.x;
        dy = PADS[i].y - enemy.y;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= bestD) {
            best = { kind: 'pad', index: i };
            bestD = dist;
        }
    }
    return best;
}

function enemyFire(state, dt) {
    var i;
    for (i = 0; i < state.enemies.length; i++) {
        var enemy = state.enemies[i];
        if (enemy.dead) continue;
        enemy.shotCool -= dt;
        if (enemy.shotCool > 0) continue;
        var target = nearestTarget(state, enemy);
        if (!target) continue;
        var dest = target.kind === 'pad' ? PADS[target.index] : { x: state.heroX, y: state.heroY - 28 };
        var dir = aimVector(enemy.x, enemy.y - 10, dest.x, dest.y);
        var damage = 1;
        var speed = 0.36;
        if (enemy.kind === 'brute') damage = 2;
        if (enemy.kind === 'boss') {
            damage = 3;
            speed = 0.48;
        }
        state.bolts.push({
            x: enemy.x,
            y: enemy.y - 10,
            vx: dir.x * speed,
            vy: dir.y * speed,
            target: target.kind,
            index: target.index || 0,
            damage: damage,
            age: 0,
            spent: false
        });
        enemy.shotCool = enemy.kind === 'runner' ? 1100 : 1500;
    }
}

function boltHits(bolt, x, y, radius) {
    var hit = pointSegDist(x, y, bolt.prevX, bolt.prevY, bolt.x, bolt.y);
    return hit.dist <= radius;
}

function moveBolts(state, dt) {
    var i;
    for (i = 0; i < state.bolts.length; i++) {
        var bolt = state.bolts[i];
        if (bolt.spent) continue;
        bolt.prevX = bolt.x;
        bolt.prevY = bolt.y;
        bolt.x += bolt.vx * dt;
        bolt.y += bolt.vy * dt;
        bolt.age += dt;
        if (bolt.target === 'pad') {
            var pad = PADS[bolt.index];
            if (pad && state.builds[bolt.index] && boltHits(bolt, pad.x, pad.y, 34)) {
                hurtBuild(state, bolt.index, bolt.damage);
                bolt.spent = true;
                continue;
            }
        } else if (state.heroHp > 0 && (boltHits(bolt, state.heroX, state.heroY, 28) || boltHits(bolt, state.heroX, state.heroY - 36, 28))) {
            hurtHero(state, bolt.damage);
            bolt.spent = true;
            continue;
        }
        if (bolt.x < -80 || bolt.x > 1360 || bolt.y < 20 || bolt.y > 700 || bolt.age > 1800) {
            bolt.spent = true;
        }
    }
}

function defenseFire(state, dt) {
    var i;
    for (i = 0; i < state.builds.length; i++) {
        var built = state.builds[i];
        if (!built || built.kind === 'wall') continue;
        if (built.flash > 0) {
            built.flash -= dt;
            if (built.flash < 0) built.flash = 0;
        }
        if (built.cool > 0) {
            built.cool -= dt;
            if (built.cool < 0) built.cool = 0;
            continue;
        }
        var spot = PADS[i];
        var reach = ROUTE.length * DEFENSE_REACH;
        if (built.kind === 'archer') {
            var origin = { kind: 'archer', index: i, range: reach, along: spot.along, maxDist: reach };
            var towerDamage = built.level >= 3 ? 2 : 1;
            var towerGap = built.level >= 3 ? 480 : built.level >= 2 ? 640 : 820;
            if (fireAt(state, spot.x + 18, spot.y - 40, shotDamage(towerDamage, state), 1, origin, false)) {
                built.cool = gapAfter(towerGap, state.ranks.drill, 180);
                built.flash = 220;
            }
        } else if (built.kind === 'ballista') {
            var cannon = { kind: 'ballista', index: i, range: reach, along: spot.along, maxDist: reach };
            var cannonDamage = 2 + built.level;
            var cannonGap = built.level >= 3 ? 700 : 980;
            if (fireAt(state, spot.x + 40, spot.y - 20, shotDamage(cannonDamage, state), 1, cannon, false)) {
                built.cool = gapAfter(cannonGap, state.ranks.drill, 280);
                built.flash = 220;
            }
        }
    }
}

function spawnAndRest(state, dt) {
    if (state.toSpawn <= 0 && state.enemies.length === 0) {
        if (!state.resting) {
            state.resting = true;
            state.clearWait = 0;
            state.note = 'Wave cleared.';
        }
        state.clearWait += dt;
        if (state.clearWait >= 1100) {
            state.wave += 1;
            state.plan = wavePlan(state.wave);
            state.toSpawn = state.plan.length;
            state.spawnIn = 700;
            state.resting = false;
            state.clearWait = 0;
            state.note = 'Wave ' + state.wave + '.';
        }
        return;
    }
    state.resting = false;
    if (state.toSpawn <= 0) return;
    state.spawnIn -= dt;
    if (state.spawnIn > 0) return;
    var index = state.plan.length - state.toSpawn;
    var kind = state.plan[index];
    if (!kind) {
        state.toSpawn = 0;
        return;
    }
    spawnEnemy(state, kind, 0);
    if (kind === 'boss') state.note = 'A big one is coming.';
    state.toSpawn -= 1;
    state.spawnIn = spawnGap(state.wave);
}

function step(state, dt) {
    if (!dt || dt < 0) return state;
    if (state.phase !== 'fight') state.buildAt = -1;
    if (state.buildAt >= 0) return state;
    state.landed = 0;
    state.hurt = 0;
    if (state.hitFlash > 0) {
        state.hitFlash -= dt;
        if (state.hitFlash < 0) state.hitFlash = 0;
    }
    if (state.heroFlash > 0) {
        state.heroFlash -= dt;
        if (state.heroFlash < 0) state.heroFlash = 0;
    }
    moveCoins(state, dt);
    if (state.phase === 'dead' || state.phase === 'level') return state;
    if (readyForLevel(state)) {
        openLevel(state);
        return state;
    }
    if (state.cooldown > 0) {
        state.cooldown -= dt;
        if (state.cooldown < 0) state.cooldown = 0;
    }
    moveEnemies(state, dt);
    if (state.phase === 'dead') {
        cleanup(state);
        return state;
    }
    enemyFire(state, dt);
    moveBolts(state, dt);
    if (state.phase === 'dead') {
        cleanup(state);
        return state;
    }
    heroFire(state);
    defenseFire(state, dt);
    moveArrows(state, dt);
    cleanup(state);
    if (readyForLevel(state)) {
        openLevel(state);
        return state;
    }
    spawnAndRest(state, dt);
    return state;
}

var CastleAttack = {
    PATH: PATH,
    PADS: PADS,
    OFFERS: OFFERS,
    UPGRADE_BOX: UPGRADE_BOX,
    pathLength: ROUTE.length,
    pointOnPath: pointOnPath,
    createRun: createRun,
    step: step,
    moveHero: moveHero,
    buy: buy,
    place: place,
    padAt: padAt,
    padsOpen: padsOpen,
    offerAt: offerAt,
    offerText: offerText,
    offerTitle: offerTitle,
    upgrade: upgrade,
    upgradePrice: upgradePrice,
    choose: choose,
    unlockLevel: unlockLevel,
    unlocked: unlocked,
    price: price,
    spawnEnemy: spawnEnemy,
    wavePlan: wavePlan
};

if (typeof module !== 'undefined') module.exports = CastleAttack;
