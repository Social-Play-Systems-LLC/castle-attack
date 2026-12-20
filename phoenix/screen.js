'use strict';
/*
 * Castle Attack on Jibo's 1280x720 face. Rules live in game.js.
 * Drag the hero. He fires on his own. The keep's health bar drops when a raider reaches the gate.
 */
var timers = require('timers');
var Game = require('./rules');

var ACT_Y = 612;
var ACT_H = 88;

function laneX(lane) {
    return 213 + lane * 427;
}

var SPRITE = {
    raider: { h: 156, ax: 0.5, ay: 0.72 },
    runner: { h: 146, ax: 0.5, ay: 0.74 },
    brute: { h: 184, ax: 0.5, ay: 0.74 },
    boss: { h: 210, ax: 0.5, ay: 0.72 },
    archer: { h: 138, ax: 0.5, ay: 0.94 },
    ballista: { h: 108, ax: 0.5, ay: 0.9 },
    coin: { h: 54, ax: 0.5, ay: 0.5 },
    arrow: { h: 72, ax: 0.5, ay: 0.1 }
};

module.exports = function createCastleAttackSkill(env) {
    var BeSkill = env.BeSkill;
    var jibo = env.jibo;

    class CastleAttackSkill extends BeSkill {
        constructor(config) {
            super(config);
            this.view = null;
            this.ready = false;
            this.generation = 0;
            this.closing = null;
            this.leaving = false;
            this.thanks = false;
            this.unlisten = [];
            this.tickTimer = null;
            this.world = null;
            this.bestWave = 0;
            this.state = Game.createRun(Math.random);
            this.lastTick = 0;
            this.buttonMode = '';
            this.notedDeath = false;
            this.notedLevel = false;
            this.lastNote = '';
            this.popupText = '';
            this.popupUntil = 0;
            this.loadBests();
        }

        loadBests() {
            var saved = (env.loadState && env.loadState()) || {};
            this.bestWave = saved.bestWave > 0 ? saved.bestWave : 0;
        }

        persist() {
            if (!env.saveState) return;
            try { env.saveState({ bestWave: this.bestWave }); } catch (e) { /* storage must not break the fight */ }
        }

        say(text) {
            if (!env.speak) return;
            try { env.speak(this, text); } catch (e) { /* speech is a bonus */ }
        }

        noteBest() {
            if (this.state && this.state.wave > this.bestWave) this.bestWave = this.state.wave;
            this.persist();
        }

        setLabel(id, text) {
            if (!this.view) return;
            var c = this.view.getComponentById(id);
            if (c && c.text !== text) c.text = text;
        }

        setFill(id, color) {
            if (!this.view) return;
            var c = this.view.getComponentById(id);
            if (c && c.style && c.style.fill !== color) c.style.fill = color;
        }

        movePart(id, x, y) {
            if (!this.view) return;
            var c = this.view.getComponentById(id);
            if (!c) return;
            if (typeof c.setTargetPosition === 'function') c.setTargetPosition(x, y, true);
        }

        flash(text) {
            this.popupText = text;
            this.popupUntil = Date.now() + 700;
        }

        onAct(index) {
            if (!this.ready || !this.state) return;
            if (this.state.phase !== 'level') return;
            Game.choose(this.state, index);
            this.sync();
        }

        pickBuild(kind) {
            var state = this.state;
            if (!state || state.buildAt < 0) return;
            var built = state.builds[state.buildAt];
            if (built && built.kind !== kind) {
                this.flash('Level up this box');
                state.buildAt = -1;
                this.sync();
                return;
            }
            if (built) {
                var up = Game.upgradePrice(state, state.buildAt);
                if (!up) {
                    this.flash('Maxed');
                    state.buildAt = -1;
                    this.sync();
                    return;
                }
                if (state.gold < up) {
                    this.flash('Need ' + up + ' gold');
                    state.buildAt = -1;
                    this.sync();
                    return;
                }
                if (Game.upgrade(state, state.buildAt)) this.flash('Box leveled');
                this.sync();
                return;
            }
            var cost = Game.price(state, kind);
            if (!cost) {
                this.flash('Maxed');
                state.buildAt = -1;
                this.sync();
                return;
            }
            if (state.gold < cost) {
                this.flash('Need ' + cost + ' gold');
                state.buildAt = -1;
                this.sync();
                return;
            }
            if (Game.place(state, state.buildAt, kind)) {
                if (kind === 'archer') this.flash('Tower placed');
                if (kind === 'wall') this.flash('Wall placed');
                if (kind === 'ballista') this.flash('Cannon placed');
            }
            this.sync();
        }

        again() {
            if (!this.ready || this.thanks) return;
            this.noteBest();
            this.notedDeath = false;
            this.notedLevel = false;
            this.lastNote = '';
            this.popupText = '';
            this.state = Game.createRun(Math.random);
            this.heardShots = 0;
            this.sync();
        }

        actCopy(index) {
            var state = this.state;
            if (state.phase !== 'level') return { title: '', detail: '' };
            var choice = state.choices[index];
            return {
                title: choice ? choice.name : '',
                detail: choice ? choice.detail : ''
            };
        }

        sync() {
            var state = this.state;
            if (!state || !this.view) return;
            if (state.phase === 'dead' && !this.notedDeath) {
                this.notedDeath = true;
                this.noteBest();
                if (state.cause === 'hero') this.say('Your hero fell.');
                else this.say('The keep fell.');
            }
            if (state.lostName) {
                this.say('The ' + state.lostName + ' was destroyed.');
                this.flash(state.lostName + ' destroyed');
                state.lostName = '';
            }
            if (state.phase === 'level' && !this.notedLevel) {
                this.notedLevel = true;
                this.say('Level ' + state.level + '. Choose a reward.');
            }
            if (state.phase !== 'level') this.notedLevel = false;
            if (state.note !== this.lastNote) {
                var previous = this.lastNote;
                this.lastNote = state.note;
                if (state.note.indexOf('big one') !== -1 && previous.indexOf('big one') === -1) {
                    this.say('A big one is coming.');
                }
            }
            if (this.thanks) {
                this.fillThanks();
                return;
            }
            this.hideThanks();
            var best = this.bestWave;
            if (state.wave > best) best = state.wave;
            this.setLabel('wave', 'Wave ' + state.wave + '    Best ' + best);
            this.setLabel('keep', 'Keep ' + state.keepHp + '/' + state.keepMax);
            this.setLabel('gold', 'Gold ' + state.gold);
            this.setLabel('level', 'Level ' + state.level + '   ' + state.xp + '/' + state.xpNext);
            var message = state.note;
            var picked = state.buildAt >= 0 ? state.builds[state.buildAt] : null;
            if (picked) message = 'Tap the card to level up.';
            else if (state.buildAt >= 0) message = 'Tap a picture you can afford.';
            if (state.phase === 'level') message = 'Tap one reward.';
            if (state.phase === 'dead') message = state.note + ' Best wave ' + this.bestWave + '. Tap Again.';
            this.setLabel('message', message);
            this.setLabel('banner', state.phase === 'level' ? 'Level ' + state.level : '');
            this.setFill('banner', '#3E2A14');
            var offer;
            var showCards = state.buildAt >= 0 && state.phase === 'fight';
            for (offer = 0; offer < 3; offer++) {
                var card = Game.OFFERS[offer];
                var caption = '';
                var captionX = card.x + card.w / 2;
                var captionY = 900;
                if (showCards && picked && offer === 1) {
                    caption = Game.offerTitle(picked.kind);
                    captionX = Game.UPGRADE_BOX.x + Game.UPGRADE_BOX.w / 2;
                    captionY = Game.UPGRADE_BOX.y + 36;
                } else if (showCards && picked && offer === 2) {
                    var upCost = Game.upgradePrice(state, state.buildAt);
                    caption = upCost ? ('Upgrade for ' + upCost) : 'Fully built.';
                    captionX = Game.UPGRADE_BOX.x + Game.UPGRADE_BOX.w / 2;
                    captionY = Game.UPGRADE_BOX.y + 84;
                } else if (showCards && !picked) {
                    caption = Game.offerTitle(card.kind);
                    captionY = card.y + 32;
                }
                this.setLabel('offer' + offer, caption);
                this.setFill('offer' + offer, '#3E2A14');
                this.movePart('offer' + offer, captionX, captionY);
            }
            var popup = '';
            if (this.popupText && Date.now() < this.popupUntil) popup = this.popupText;
            this.setLabel('popup', popup);
            if (state.hurt) this.flash('-' + state.hurt + ' keep');
            var i;
            for (i = 0; i < 3; i++) {
                var copy = this.actCopy(i);
                this.setLabel('act' + i + 'Title', copy.title);
                this.setLabel('act' + i + 'Detail', copy.detail);
                this.setFill('act' + i + 'Title', state.phase === 'level' ? '#3E2A14' : '#FFFFFF');
                this.setFill('act' + i + 'Detail', state.phase === 'level' ? '#5A3E22' : '#FFF4D0');
            }
            var showRewards = state.phase === 'level';
            var slots = [
                { id: 'act0', x: 63, title: 'act0Title', tx: 178, detail: 'act0Detail', dx: 178 },
                { id: 'act1', x: 309, title: 'act1Title', tx: 424, detail: 'act1Detail', dx: 424 },
                { id: 'act2', x: 555, title: 'act2Title', tx: 670, detail: 'act2Detail', dx: 670 }
            ];
            var s;
            for (s = 0; s < slots.length; s++) {
                var slot = slots[s];
                var y = showRewards ? ACT_Y : 900;
                this.movePart(slot.id, slot.x, y);
                this.movePart(slot.title, slot.tx, showRewards ? 642 : 900);
                this.movePart(slot.detail, slot.dx, showRewards ? 674 : 900);
            }
            var mode = showRewards ? 'level' : 'fight';
            if (mode !== this.buttonMode) {
                this.buttonMode = mode;
                this.paintButtons();
            }
        }

        paintButtons() {
            if (!this.view || !global.PIXI) return;
            var PIXI = global.PIXI;
            var level = this.state && this.state.phase === 'level';
            var specs = [
                { id: 'act0', w: 230, color: level ? 0xF0C14A : 0x3D7CC8 },
                { id: 'act1', w: 230, color: level ? 0xF0C14A : 0xC4843C },
                { id: 'act2', w: 230, color: level ? 0xF0C14A : 0x8D5A32 },
                { id: 'again', w: 200, color: 0x3DB8B0 },
                { id: 'exit', w: 200, color: 0x607D8B }
            ];
            var i;
            for (i = 0; i < specs.length; i++) {
                var button = this.view.getComponentById(specs[i].id);
                if (!button || !button.display) continue;
                while (button.display.children && button.display.children.length) {
                    button.display.removeChild(button.display.children[0]);
                }
                if (!level && specs[i].id.indexOf('act') === 0) continue;
                var paint = new PIXI.Graphics();
                paint.lineStyle(3, 0x3E2A14, 1);
                paint.beginFill(specs[i].color);
                paint.drawRoundedRect(1, 1, specs[i].w - 2, ACT_H - 2, 16);
                paint.endFill();
                button.display.addChild(paint);
            }
        }

        ensureArt() {
            if (!this.view || !global.PIXI || this.world) return;
            var PIXI = global.PIXI;
            var bg = new PIXI.Graphics();
            bg.beginFill(0x62C45C);
            bg.drawRect(0, 0, 1280, 720);
            bg.endFill();
            this.view.stage.addChildAt(bg, 0);
            this.world = new PIXI.Graphics();
            this.view.stage.addChildAt(this.world, 1);
            this.paintButtons();
            this.bindDrag(PIXI);
            return;
            var Container = PIXI.Container || PIXI.DisplayObjectContainer;
            if (this.cast) this.view.stage.addChildAt(this.cast, 1);
            this.view.stage.addChildAt(this.world, 2);
            this.textures = {};
            this.pool = {};
            var kinds = ['field', 'keep', 'raider', 'runner', 'brute', 'boss', 'archer', 'ballista', 'coin', 'arrow', 'plank'];
            var i;
            for (i = 0; i < kinds.length; i++) {
                this.textures[kinds[i]] = loadTexture(kinds[i]);
                this.pool[kinds[i]] = [];
            }
            this.shadows = new PIXI.Graphics();
            if (this.cast) this.cast.addChild(this.shadows);
            this.fieldSprite = this.pin('field', 0, 96, 1280, 500, 0, 0);
            this.keepSprite = this.pin('keep', 640, 604, 1180, 196, 0.5, 1);
            this.plankSprite = this.pin('plank', 640, 290, 520, 100, 0.5, 0.5);
            if (this.plankSprite) this.plankSprite.visible = false;
            this.paintButtons();
            var self = this;
            if (typeof document !== 'undefined') {
                var nodes = document.getElementsByTagName('img');
                for (i = 0; i < nodes.length; i++) {
                    if (nodes[i].id && nodes[i].id.indexOf('spr-') === 0 && !nodes[i].complete) {
                        nodes[i].onload = function () { self.draw(); };
                    }
                }
            }
        }

        pin(kind, x, y, w, h, ax, ay) {
            if (!this.cast || !this.textures[kind]) return null;
            var sprite = new global.PIXI.Sprite(this.textures[kind]);
            setAnchor(sprite, ax, ay);
            sprite.x = x;
            sprite.y = y;
            if (w) sprite.width = w;
            if (h) sprite.height = h;
            this.cast.addChild(sprite);
            return sprite;
        }

        claim(kind) {
            if (!this.cast || !this.textures[kind]) return null;
            var list = this.pool[kind];
            var i;
            for (i = 0; i < list.length; i++) {
                if (!list[i].used) {
                    list[i].used = true;
                    list[i].visible = true;
                    this.cast.addChild(list[i]);
                    return list[i];
                }
            }
            var sprite = new global.PIXI.Sprite(this.textures[kind]);
            var spec = SPRITE[kind];
            setAnchor(sprite, spec.ax, spec.ay);
            sprite.used = true;
            list.push(sprite);
            this.cast.addChild(sprite);
            return sprite;
        }

        releasePool() {
            var kind;
            for (kind in this.pool) {
                if (!this.pool.hasOwnProperty(kind)) continue;
                if (kind === 'field' || kind === 'keep' || kind === 'plank') continue;
                var list = this.pool[kind];
                var i;
                for (i = 0; i < list.length; i++) {
                    list[i].used = false;
                    list[i].visible = false;
                }
            }
        }

        fit(sprite, kind) {
            var spec = SPRITE[kind];
            var tex = sprite.texture;
            var th = tex && tex.height;
            if (!th && tex && tex.frame) th = tex.frame.height;
            if (!th) return;
            var scale = spec.h / th;
            sprite._fit = scale;
            if (sprite.scale) {
                sprite.scale.x = scale;
                sprite.scale.y = scale;
            }
        }

        placeSprites(now) {
            if (!this.cast || !textureReady(this.textures && this.textures.raider)) return false;
            var state = this.state;
            this.releasePool();
            if (this.fieldSprite) {
                this.fieldSprite.width = 1280;
                this.fieldSprite.height = 500;
                this.fieldSprite.visible = true;
            }
            if (this.keepSprite) {
                this.keepSprite.width = 1180;
                this.keepSprite.height = 196;
                this.keepSprite.visible = true;
            }
            if (this.plankSprite) {
                this.plankSprite.visible = state.phase === 'level';
                if (state.phase === 'level') this.cast.addChild(this.plankSprite);
            }
            var ready = 1;
            if (state.fireGap > 0) ready = 1 - state.cooldown / state.fireGap;
            if (ready < 0) ready = 0;
            if (ready > 1) ready = 1;
            var shadows = this.shadows;
            if (shadows && typeof shadows.clear === 'function') shadows.clear();
            var lane;
            for (lane = 0; lane < 3; lane++) {
                var bow = this.claim('archer');
                if (!bow) break;
                this.fit(bow, 'archer');
                bow.x = laneX(lane);
                bow.y = 552;
                bow.tint = ready > 0.94 ? 0xFFFFFF : 0x8A938C;
                stampShadow(shadows, bow.x, bow.y - 6, 34);
            }
            var a;
            for (a = 0; a < state.archers; a++) {
                var extra = this.claim('archer');
                if (!extra) break;
                this.fit(extra, 'archer');
                extra.x = 390 + a * 52;
                extra.y = 540;
                extra.tint = 0xFFFFFF;
                stampShadow(shadows, extra.x, extra.y - 4, 28);
            }
            for (a = 0; a < state.ballistas; a++) {
                var ball = this.claim('ballista');
                if (!ball) break;
                this.fit(ball, 'ballista');
                ball.x = 860 + a * 160;
                ball.y = 556;
                ball.tint = 0xFFFFFF;
                stampShadow(shadows, ball.x, ball.y - 4, 46);
            }
            var e;
            for (e = 0; e < state.enemies.length; e++) {
                var enemy = state.enemies[e];
                var unit = this.claim(enemy.kind);
                if (!unit) continue;
                this.fit(unit, enemy.kind);
                unit.x = laneX(enemy.lane);
                unit.y = enemy.y;
                unit.tint = 0xFFFFFF;
                var spec = SPRITE[enemy.kind];
                stampShadow(shadows, unit.x, enemy.y + spec.h * (1 - spec.ay) - 8, spec.h * 0.22);
            }
            var c;
            for (c = 0; c < state.coins.length; c++) {
                var coin = this.claim('coin');
                if (!coin) break;
                this.fit(coin, 'coin');
                var pulse = 1 + Math.sin(now / 180 + state.coins[c].id) * 0.05;
                if (coin.scale && coin._fit) {
                    coin.scale.x = coin._fit * pulse;
                    coin.scale.y = coin._fit * pulse;
                }
                coin.x = laneX(state.coins[c].lane);
                coin.y = state.coins[c].y;
                coin.tint = 0xFFFFFF;
            }
            var n;
            for (n = 0; n < state.arrows.length; n++) {
                var shot = this.claim('arrow');
                if (!shot) break;
                this.fit(shot, 'arrow');
                shot.x = laneX(state.arrows[n].lane);
                shot.y = state.arrows[n].y;
                shot.tint = 0xFFFFFF;
            }
            return true;
        }

        draw() {
            this.ensureArt();
            if (!this.world || !this.state) return;
            var g = this.world;
            if (typeof g.clear === 'function') g.clear();
            if (g.lineStyle) g.lineStyle(0, 0, 0);
            drawScene(g, this.state);
            if (this.thanks) drawThanks(g);
        }

        startTick() {
            var self = this;
            this.lastTick = Date.now();
            this.tickTimer = timers.setInterval(function () {
                if (!self.ready || !self.state) return;
                var now = Date.now();
                var dt = now - self.lastTick;
                self.lastTick = now;
                if (dt > 80) dt = 80;
                if (dt < 0) dt = 0;
                if (self.thanks) {
                    if (Date.now() >= self.thanksUntil) self.leave();
                    else {
                        self.sync();
                        self.draw();
                    }
                    return;
                }
                Game.step(self.state, dt);
                if (self.state.landed) self.flash('+' + self.state.landed + ' gold');
                self.hearShots();
                self.sync();
                self.draw();
            }, 50);
        }

        stopTick() {
            if (this.tickTimer) {
                timers.clearInterval(this.tickTimer);
                this.tickTimer = null;
            }
        }

        hearShots() {
            if (!this.state) return;
            var count = this.state.shotCount || 0;
            if (this.heardShots === undefined || this.heardShots === null) this.heardShots = 0;
            var fresh = count - this.heardShots;
            this.heardShots = count;
            if (fresh < 1) return;
            if (fresh > 3) fresh = 3;
            var i;
            for (i = 0; i < fresh; i++) this.playShot();
        }

        playShot() {
            var AC = global.AudioContext || global.webkitAudioContext;
            if (!AC) return;
            if (!this.audioCtx) {
                try { this.audioCtx = new AC(); }
                catch (err) { return; }
            }
            var ctx = this.audioCtx;
            if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
                try { ctx.resume(); } catch (err) {}
            }
            var rate = ctx.sampleRate || 22050;
            var length = Math.floor(rate * 0.16);
            if (length < 1) return;
            var buffer;
            try { buffer = ctx.createBuffer(1, length, rate); }
            catch (err) { return; }
            var data = buffer.getChannelData(0);
            var phase = 0;
            var seed = 2463534242;
            var i;
            for (i = 0; i < length; i++) {
                var time = i / rate;
                seed = (seed * 1664525 + 1013904223) >>> 0;
                var noise = (seed / 4294967296) * 2 - 1;
                var freq = 1100 * Math.exp(-time * 13) + 190;
                phase += freq / rate;
                var env = Math.exp(-time * 15);
                var click = time < 0.01 ? (1 - time / 0.01) : 0;
                var sample = (Math.sin(phase * 6.283185) * 0.62 + noise * 0.22 * Math.exp(-time * 30) + click * 0.35) * env;
                if (sample > 1) sample = 1;
                if (sample < -1) sample = -1;
                data[i] = sample;
            }
            try {
                var src = ctx.createBufferSource();
                var gain = ctx.createGain();
                src.buffer = buffer;
                gain.gain.value = 0.85;
                src.connect(gain);
                gain.connect(ctx.destination);
                if (typeof src.start === 'function') src.start(0);
                else if (typeof src.noteOn === 'function') src.noteOn(0);
            } catch (err) {}
        }

        bindDrag(PIXI) {
            if (this.dragPad || !this.view || !this.view.stage || !PIXI) return;
            var self = this;
            var pad = new PIXI.Graphics();
            pad.interactive = true;
            if (PIXI.Rectangle) pad.hitArea = new PIXI.Rectangle(0, 100, 1280, 490);
            function pointOf(event) {
                if (!event) return null;
                var data = event.data;
                if (data && typeof data.getLocalPosition === 'function') {
                    var local = data.getLocalPosition(self.view.stage);
                    if (local) return { x: local.x, y: local.y };
                }
                if (data && data.global) return { x: data.global.x, y: data.global.y };
                if (event.global) return { x: event.global.x, y: event.global.y };
                var touch = (event.touches && event.touches[0]) || (event.changedTouches && event.changedTouches[0]);
                if (touch && typeof touch.clientX === 'number') return { x: touch.clientX, y: touch.clientY };
                if (typeof event.clientX === 'number') return { x: event.clientX, y: event.clientY };
                return null;
            }
            self.handledAt = 0;
            function finishTap(p) {
                if (self.thanks) return;
                if (!p || !self.state || self.state.phase !== 'fight') return;
                var menuOpen = self.state.buildAt >= 0;
                var kind = menuOpen ? Game.offerAt(p.x, p.y, self.state) : '';
                var dismiss = menuOpen && !kind;
                if (!dismiss && Date.now() - self.handledAt < 280) return;
                self.handledAt = Date.now();
                if (menuOpen) {
                    if (kind) self.pickBuild(kind);
                    else self.state.buildAt = -1;
                    self.sync();
                    self.draw();
                    return;
                }
                var spot = Game.padAt(self.state, p.x, p.y);
                if (spot >= 0 && self.state.builds) {
                    self.state.buildAt = spot;
                    self.state.note = self.state.builds[spot] ? 'Level up this box.' : 'Choose a defense you can afford.';
                    self.sync();
                    self.draw();
                }
            }
            function down(event) {
                if (self.thanks) return;
                if (!self.state || self.state.phase !== 'fight') return;
                var p = pointOf(event);
                self.downAt = p;
                self.dragged = false;
                self.dragging = false;
                self.dragOffset = null;
                if (!p || self.state.buildAt >= 0) return;
                var spot = Game.padAt(self.state, p.x, p.y);
                if (spot >= 0) return;
                var ox = self.state.heroX - p.x;
                var oy = self.state.heroY - p.y;
                if (ox * ox + oy * oy > 240 * 240) return;
                if (ox * ox + oy * oy < 80 * 80) {
                    ox = 0;
                    oy = -130;
                }
                self.dragOffset = { x: ox, y: oy };
            }
            function move(event) {
                if (self.thanks) return;
                if (!self.state || self.state.phase !== 'fight' || !self.downAt) return;
                var p = pointOf(event);
                if (!p) return;
                var dx = p.x - self.downAt.x;
                var dy = p.y - self.downAt.y;
                if (dx * dx + dy * dy > 400) self.dragged = true;
                if (self.state.buildAt >= 0 || !self.dragged || !self.dragOffset) return;
                self.dragging = true;
                Game.moveHero(self.state, p.x + self.dragOffset.x, p.y + self.dragOffset.y);
            }
            function up(event) {
                var p = pointOf(event) || self.downAt;
                var dragged = self.dragged;
                self.dragging = false;
                self.dragged = false;
                self.downAt = null;
                if (!dragged) finishTap(p);
            }
            var names = ['pointerdown', 'mousedown', 'touchstart'];
            var moves = ['pointermove', 'mousemove', 'touchmove'];
            var ups = ['pointerup', 'pointerupoutside', 'mouseup', 'touchend', 'touchendoutside'];
            var i;
            for (i = 0; i < names.length; i++) pad.on(names[i], down);
            pad.on('tap', function (event) { finishTap(pointOf(event)); });
            for (i = 0; i < moves.length; i++) pad.on(moves[i], move);
            for (i = 0; i < ups.length; i++) pad.on(ups[i], up);
            this.view.stage.addChild(pad);
            this.dragPad = pad;
        }

        stopShotSound() {
            if (this.audioCtx && typeof this.audioCtx.close === 'function') {
                try { this.audioCtx.close(); } catch (err) {}
            }
            this.audioCtx = null;
            this.heardShots = null;
        }

        open() {
            if (this.view) {
                var again = this;
                this.close(function () {
                    if (!again.view) again.open();
                    else again.exit({ noElementsOfSurprise: true });
                });
                return;
            }
            this.leaving = false;
            this.thanks = false;
            this.loadBests();
            this.notedDeath = false;
            this.notedLevel = false;
            this.lastNote = '';
            this.popupText = '';
            this.buttonMode = '';
            this.state = Game.createRun(Math.random);
            this.heardShots = 0;
            var self = this;
            var views = jibo.face.views;
            var generation = ++this.generation;

            function label(id, text, x, y, size, color, width) {
                return {
                    type: 'Label', id: id, text: text, position: { x: x, y: y },
                    targetAnchor: { x: 0.5, y: 0.5 }, bounds: { width: width || 1160, height: Math.ceil(size * 1.35) },
                    style: {
                        fontFamily: 'Proxima Nova Soft', fontSize: size,
                        fill: color || '#FFFFFF', align: 'center', fontWeight: 'bold'
                    }
                };
            }
            function button(id, x, y, w, h, onTap) {
                return {
                    type: 'Button', id: id, assets: [], position: { x: x, y: y },
                    hitArea: { x: 0, y: 0, width: w, height: h },
                    action: {
                        type: views.ActionData.CALLBACK,
                        data: {
                            callback: function () {
                                if (!self.ready || views.currentView !== view || view.inputLocked) return;
                                onTap();
                            }
                        }
                    }
                };
            }

            var archers = [];

            var view = views.createView('View', {
                viewConfig: {
                    type: 'View', id: 'castle-attack', category: 'gui',
                    ignoreSwipeDown: true, transitionStageOnly: true
                },
                componentConfigs: [
                    label('wave', '', 220, 34, 26, '#E8F5E9', 420),
                    label('keep', '', 161, 121, 16, '#2A1A12', 150),
                    label('gold', '', 800, 34, 26, '#FFE082', 240),
                    label('level', '', 1100, 34, 26, '#FFF8E1', 300),
                    label('message', '', 640, 76, 24, '#C8E6C9', 1200),
                    label('popup', '', 640, 126, 30, '#FFD54F', 700),
                    label('banner', '', 640, 290, 42, '#3E2A14', 460),
                    label('offer0', '', 410, 900, 26, '#3E2A14', 230),
                    label('offer1', '', 640, 900, 26, '#3E2A14', 280),
                    label('offer2', '', 640, 900, 26, '#3E2A14', 420),
                    label('logo1', '', 286, 900, 34, '#FFFFFF', 400),
                    label('logo2', '', 286, 900, 34, '#FFFFFF', 400),
                    label('thanksTitle', '', 900, 900, 34, '#FFFFFF', 520),
                    label('thanksBody', '', 900, 900, 24, '#E8F1FA', 520),
                    label('thanksUrl', '', 900, 900, 26, '#7FD4FF', 520),
                    label('thanksCopy', '', 560, 900, 20, '#C5D0DC', 760),
                    label('thanksHint', '', 1117, 900, 18, '#FFE082', 200)
                ].concat(archers, [
                    button('act0', 63, ACT_Y, 230, ACT_H, function () { self.onAct(0); }),
                    label('act0Title', '', 178, 642, 22, '#FFFFFF', 210),
                    label('act0Detail', '', 178, 674, 16, '#FFF8E1', 210),
                    button('act1', 309, ACT_Y, 230, ACT_H, function () { self.onAct(1); }),
                    label('act1Title', '', 424, 642, 22, '#FFFFFF', 210),
                    label('act1Detail', '', 424, 674, 16, '#FFF8E1', 210),
                    button('act2', 555, ACT_Y, 230, ACT_H, function () { self.onAct(2); }),
                    label('act2Title', '', 670, 642, 22, '#FFFFFF', 210),
                    label('act2Detail', '', 670, 674, 16, '#FFF8E1', 210),
                    button('again', 801, ACT_Y, 200, ACT_H, function () { self.again(); }),
                    label('againLabel', 'Again', 901, 656, 24, '#FFFFFF', 180),
                    button('exit', 1017, ACT_Y, 200, ACT_H, function () { self.showThanks(); }),
                    label('exitLabel', 'Exit', 1117, 656, 24, '#FFFFFF', 180)
                ])
            });
            this.view = view;
            view.viewStateStacked = true;
            view.addAction(views.ActionData.CALLBACK, {
                callback: function () { self.leave(); }
            }, true, false, views.GESTURE.SWIPE_DOWN);

            views.changeView({
                addView: view, transitionOpen: views.TRANSITION.IN, transitionClose: views.TRANSITION.OUT
            }, function () {
                if (self.generation !== generation || self.view !== view || self.leaving) return;
                self.ready = true;
                [jibo.jetstream.events.hjHeard, jibo.system.events.touchOn].forEach(function (event) {
                    var go = function () { self.leave(); };
                    event.on(go);
                    self.unlisten.push(function () { event.off(go); });
                });
                self.startTick();
                self.sync();
                self.draw();
                self.say('Castle Attack. Drag your hero. Tap the box to build. Raiders shoot back.');
            }, function () {
                if (self.generation === generation && self.view === view) self.leave();
            }, function () {
                if (self.generation !== generation || self.view !== view || self.leaving) return;
                self.ensureArt();
                self.sync();
                self.draw();
            });
        }

        showThanks() {
            if (this.thanks) {
                this.leave();
                return;
            }
            if (!this.view || this.leaving || this.closing) return;
            this.thanks = true;
            this.thanksUntil = Date.now() + 20000;
            this.say('Thank you for playing.');
            this.sync();
            this.draw();
        }

        fillThanks() {
            this.setLabel('wave', '');
            this.setLabel('keep', '');
            this.setLabel('gold', '');
            this.setLabel('level', '');
            this.setLabel('message', '');
            this.setLabel('popup', '');
            this.setLabel('banner', '');
            this.setLabel('offer0', '');
            this.setLabel('offer1', '');
            this.setLabel('offer2', '');
            this.setLabel('act0Title', '');
            this.setLabel('act0Detail', '');
            this.setLabel('act1Title', '');
            this.setLabel('act1Detail', '');
            this.setLabel('act2Title', '');
            this.setLabel('act2Detail', '');
            this.setLabel('againLabel', '');
            this.movePart('again', 801, 900);
            this.movePart('againLabel', 901, 900);
            this.movePart('act0', 63, 900);
            this.movePart('act1', 309, 900);
            this.movePart('act2', 555, 900);
            this.setLabel('logo1', 'SOCIAL PLAY');
            this.setLabel('logo2', 'SYSTEMS');
            this.setFill('logo1', '#FFFFFF');
            this.setFill('logo2', '#FFFFFF');
            this.movePart('logo1', 286, 196);
            this.movePart('logo2', 286, 242);
            this.setLabel('thanksTitle', 'Thank you for playing!');
            this.setLabel('thanksBody', 'See more of our games at');
            this.setLabel('thanksUrl', 'SocialPlaySystems.com');
            this.setLabel('thanksCopy', '(c) 2026 Social Play Systems, LLC. All rights reserved.');
            this.setLabel('thanksHint', 'Tap Exit to leave');
            this.setFill('thanksTitle', '#FFFFFF');
            this.setFill('thanksBody', '#E8F1FA');
            this.setFill('thanksUrl', '#7FD4FF');
            this.setFill('thanksCopy', '#C5D0DC');
            this.setFill('thanksHint', '#FFE082');
            this.movePart('thanksTitle', 900, 118);
            this.movePart('thanksBody', 900, 168);
            this.movePart('thanksUrl', 900, 500);
            this.movePart('thanksCopy', 620, 568);
            this.movePart('thanksHint', 1117, 590);
            this.movePart('exit', 1017, ACT_Y);
            this.movePart('exitLabel', 1117, 656);
        }

        hideThanks() {
            this.setLabel('logo1', '');
            this.setLabel('logo2', '');
            this.setLabel('thanksTitle', '');
            this.setLabel('thanksBody', '');
            this.setLabel('thanksUrl', '');
            this.setLabel('thanksCopy', '');
            this.setLabel('thanksHint', '');
            this.movePart('logo1', 286, 900);
            this.movePart('logo2', 286, 900);
            this.movePart('thanksTitle', 900, 900);
            this.movePart('thanksBody', 900, 900);
            this.movePart('thanksUrl', 900, 900);
            this.movePart('thanksCopy', 560, 900);
            this.movePart('thanksHint', 1117, 900);
            this.movePart('again', 801, ACT_Y);
            this.movePart('againLabel', 901, 656);
        }

        leave() {
            if (!this.view || this.leaving || this.closing) return;
            this.leaving = true;
            this.ready = false;
            this.noteBest();
            this.exit({ noElementsOfSurprise: true });
        }

        destroy(done) { this.close(done); }

        close(done) {
            done = done || function () {};
            if (this.closing) { this.closing.then(function () { done(); }, done); return; }
            var self = this;
            var view = this.view;
            var views = jibo.face.views;
            this.ready = false;
            this.generation++;
            this.stopTick();
            this.stopShotSound();
            this.unlisten.splice(0).forEach(function (off) { off(); });
            this.world = null;
            this.cast = null;
            this.shadows = null;
            this.textures = null;
            var silence = (env.stopSpeech ? env.stopSpeech(this) : null) || Promise.resolve();
            this.closing = silence.then(function () {
                return new Promise(function (resolve, reject) {
                    var finished = false;
                    var event = views.events.process;
                    var timer = timers.setTimeout(function () {
                        finish(new Error('castleattack_close_timeout'));
                    }, 2500);
                    function finish(error) {
                        if (finished) return;
                        finished = true;
                        timers.clearTimeout(timer);
                        event.off(attempt);
                        if (error) reject(error); else resolve();
                    }
                    function attempt() {
                        if (finished) return;
                        if (!view || view.state === 'destroyed') { finish(); return; }
                        var process = views._viewProcess;
                        if (process && (process.active || (process.processQueue && process.processQueue.length))) return;
                        if (views.currentView !== view) { finish(new Error('castleattack_view_covered')); return; }
                        views.changeView({ remove: true, transitionClose: views.TRANSITION.NONE }, function () {
                            if (view.state !== 'destroyed') { finish(new Error('castleattack_view_retained')); return; }
                            finish();
                        }, function () { finish(new Error('castleattack_view_close_failed')); });
                    }
                    event.on(attempt);
                    attempt();
                });
            }).then(function () {
                self.view = null;
                self.closing = null;
                if (env.releaseFocus) env.releaseFocus();
            });
            this.closing.then(function () { done(); }, done);
        }
    }
    return CastleAttackSkill;
};

function drawField(g, state, now) {
    var lane;
    for (lane = 0; lane < 3; lane++) {
        g.beginFill(lane === 1 ? 0x1B4636 : 0x163C2E);
        g.drawRect(lane * 427, 96, 426, 500);
        g.endFill();
    }
    g.beginFill(0x0E2A22);
    g.drawRect(424, 96, 6, 500);
    g.drawRect(851, 96, 6, 500);
    g.endFill();

    g.beginFill(0x5D4037);
    g.drawRoundedRect(70, 508, 1140, 84, 16);
    g.endFill();
    g.beginFill(0x3E2723);
    g.drawRoundedRect(70, 508, 1140, 16, 8);
    g.endFill();
    var merlon;
    for (merlon = 0; merlon < 9; merlon++) {
        g.beginFill(0x6D4C41);
        g.drawRect(110 + merlon * 124, 496, 54, 22);
        g.endFill();
    }
    g.beginFill(0xFFD54F);
    g.drawRoundedRect(590, 528, 100, 64, 12);
    g.endFill();
    g.beginFill(0x3E2723);
    g.drawRoundedRect(612, 548, 56, 44, 28);
    g.endFill();

    var ratio = state.keepMax > 0 ? state.keepHp / state.keepMax : 0;
    if (ratio < 0) ratio = 0;
    if (ratio > 1) ratio = 1;
    g.beginFill(0x2A1A16);
    g.drawRoundedRect(150, 556, 400, 14, 7);
    g.endFill();
    g.beginFill(ratio > 0.3 ? 0x66BB6A : 0xE53935);
    g.drawRoundedRect(150, 556, 400 * ratio, 14, 7);
    g.endFill();

    var ready = 1;
    if (state.fireGap > 0) ready = 1 - state.cooldown / state.fireGap;
    if (ready < 0) ready = 0;
    if (ready > 1) ready = 1;
    for (lane = 0; lane < 3; lane++) drawBow(g, laneX(lane), 468, ready);

    var a;
    for (a = 0; a < state.archers; a++) drawArcher(g, 470 + a * 42, 470);
    for (a = 0; a < state.ballistas; a++) drawBallista(g, 860 + a * 70, 468);

    var e;
    for (e = 0; e < state.enemies.length; e++) drawEnemy(g, state.enemies[e], now);
    var c;
    var pulse = 2 + Math.sin(now / 180) * 2;
    for (c = 0; c < state.coins.length; c++) drawCoin(g, state.coins[c], pulse);
    var arrow;
    for (arrow = 0; arrow < state.arrows.length; arrow++) drawArrow(g, state.arrows[arrow]);

    if (state.phase === 'level') {
        g.beginFill(0xF9A825);
        g.drawRoundedRect(430, 250, 420, 80, 22);
        g.endFill();
    }
}

function drawBow(g, x, y, ready) {
    g.beginFill(0x8D6E63);
    g.drawRoundedRect(x - 10, y - 26, 20, 52, 10);
    g.endFill();
    g.beginFill(0xFFE082);
    g.drawRoundedRect(x - 4, y - 36, 8, 16 + Math.round(22 * ready), 4);
    g.endFill();
}

function drawArcher(g, x, y) {
    g.beginFill(0x1565C0);
    g.drawCircle(x, y, 14);
    g.endFill();
    g.beginFill(0xFFE082);
    g.drawCircle(x, y - 16, 8);
    g.endFill();
}

function drawBallista(g, x, y) {
    g.beginFill(0x4E342E);
    g.drawRoundedRect(x - 22, y - 8, 44, 24, 6);
    g.endFill();
    g.beginFill(0xFF8A65);
    g.moveTo(x, y - 28);
    g.lineTo(x + 10, y - 4);
    g.lineTo(x - 10, y - 4);
    g.endFill();
}

function drawCoin(g, coin, pulse) {
    var x = laneX(coin.lane);
    g.beginFill(0xFF8F00);
    g.drawCircle(x, coin.y, 20 + pulse);
    g.endFill();
    g.beginFill(0xFFD54F);
    g.drawCircle(x, coin.y, 14);
    g.endFill();
    g.beginFill(0xFF8F00);
    g.drawCircle(x, coin.y, 6);
    g.endFill();
}

function drawEnemy(g, enemy, now) {
    var x = laneX(enemy.lane);
    var bob = Math.sin(now / 200 + enemy.id) * 3;
    var y = enemy.y + bob;
    var color = 0xE85D4C;
    if (enemy.kind === 'runner') color = 0xFFB74D;
    if (enemy.kind === 'brute') color = 0x7E57C2;
    if (enemy.kind === 'boss') color = 0xC62828;
    var r = enemy.radius;
    g.beginFill(0x0A241C);
    g.drawRoundedRect(x - r * 0.5, y + r * 0.45, r, 8, 4);
    g.endFill();
    g.beginFill(color);
    g.drawCircle(x, y, r);
    g.endFill();
    g.beginFill(0xFFFFFF);
    g.drawCircle(x - r * 0.28, y - r * 0.12, r * 0.16);
    g.drawCircle(x + r * 0.28, y - r * 0.12, r * 0.16);
    g.endFill();
    g.beginFill(0x102027);
    g.drawCircle(x - r * 0.26, y - r * 0.1, r * 0.07);
    g.drawCircle(x + r * 0.26, y - r * 0.1, r * 0.07);
    g.endFill();
    if (enemy.kind === 'boss') {
        g.beginFill(0xFFD54F);
        g.drawRect(x - r * 0.55, y - r - 8, r * 0.28, 12);
        g.drawRect(x - r * 0.12, y - r - 14, r * 0.24, 18);
        g.drawRect(x + r * 0.27, y - r - 8, r * 0.28, 12);
        g.endFill();
    }
    var bar = r * 1.6;
    var hp = enemy.hp > 0 ? enemy.hp / enemy.maxHp : 0;
    if (hp < 0) hp = 0;
    if (hp > 1) hp = 1;
    g.beginFill(0x102027);
    g.drawRect(x - bar / 2, y - r - 24, bar, 6);
    g.endFill();
    g.beginFill(0x66BB6A);
    g.drawRect(x - bar / 2, y - r - 24, bar * hp, 6);
    g.endFill();
}

function loadTexture(kind) {
    var PIXI = global.PIXI;
    if (!PIXI) return null;
    if (typeof document !== 'undefined') {
        var img = document.getElementById('spr-' + kind);
        if (img) {
            try { return new PIXI.Texture(new PIXI.BaseTexture(img)); }
            catch (e) { /* the page image was not usable */ }
        }
    }
    if (typeof PIXI.Texture.fromImage === 'function') {
        try { return PIXI.Texture.fromImage('art/' + kind + '.png'); }
        catch (e2) { return null; }
    }
    return null;
}

function setAnchor(sprite, ax, ay) {
    if (!sprite || !sprite.anchor) return;
    sprite.anchor.x = ax;
    sprite.anchor.y = ay;
}

function textureReady(tex) {
    if (!tex || !tex.baseTexture) return false;
    var base = tex.baseTexture;
    if (base.hasLoaded || base.width > 2) return true;
    var source = base.source || base.image || base.resource;
    if (source && (source.naturalWidth > 0 || source.width > 2)) return true;
    if (typeof document !== 'undefined') {
        var img = document.getElementById('spr-raider');
        if (img && img.complete && img.naturalWidth > 0) return true;
    }
    return false;
}

function stampShadow(g, x, y, rx) {
    if (!g) return;
    g.beginFill(0x120E0A);
    g.drawRoundedRect(x - rx, y, rx * 2, 12, 6);
    g.endFill();
}

function drawBars(g, state) {
    var ratio = state.keepMax ? state.keepHp / state.keepMax : 0;
    if (ratio < 0) ratio = 0;
    if (ratio > 1) ratio = 1;
    g.beginFill(0x1A120E);
    g.drawRoundedRect(168, 566, 340, 12, 6);
    g.endFill();
    g.beginFill(ratio > 0.3 ? 0x7CB342 : 0xD32F2F);
    g.drawRoundedRect(168, 566, 340 * ratio, 12, 6);
    g.endFill();
    var e;
    for (e = 0; e < state.enemies.length; e++) {
        var enemy = state.enemies[e];
        var spec = SPRITE[enemy.kind] || SPRITE.raider;
        var top = enemy.y - spec.h * spec.ay;
        var x = laneX(enemy.lane);
        var hp = enemy.maxHp ? enemy.hp / enemy.maxHp : 0;
        if (hp < 0) hp = 0;
        if (hp > 1) hp = 1;
        g.beginFill(0x140E0C);
        g.drawRoundedRect(x - 24, top - 12, 48, 5, 2);
        g.endFill();
        g.beginFill(0x8BC34A);
        g.drawRoundedRect(x - 24, top - 12, 48 * hp, 5, 2);
        g.endFill();
    }
}

function ink(g) {
    if (g.lineStyle) g.lineStyle(0, 0, 0);
}

function disc(g, x, y, r, color) {
    ink(g);
    g.beginFill(0x3A2C24);
    g.drawCircle(x, y, r + 2);
    g.endFill();
    g.beginFill(color);
    g.drawCircle(x, y, r);
    g.endFill();
}

function tuft(g, x, y) {
    ink(g);
    g.beginFill(0x3E9A48);
    g.moveTo(x, y - 10);
    g.lineTo(x + 5, y);
    g.lineTo(x - 5, y);
    g.endFill();
    g.beginFill(0x67C85A);
    g.moveTo(x - 4, y - 7);
    g.lineTo(x, y);
    g.lineTo(x - 8, y);
    g.endFill();
}

function tree(g, x, y, scale) {
    var s = scale || 1;
    ink(g);
    g.beginFill(0x2A6234);
    g.drawEllipse(x, y + 6 * s, 30 * s, 9 * s);
    g.endFill();
    g.beginFill(0x3E2614);
    g.moveTo(x - 8 * s, y + 4 * s);
    g.lineTo(x - 5 * s, y - 34 * s);
    g.lineTo(x + 5 * s, y - 34 * s);
    g.lineTo(x + 9 * s, y + 4 * s);
    g.endFill();
    g.beginFill(0x6B4426);
    g.moveTo(x - 4 * s, y + 2 * s);
    g.lineTo(x - 2 * s, y - 30 * s);
    g.lineTo(x + 3 * s, y - 30 * s);
    g.lineTo(x + 5 * s, y + 2 * s);
    g.endFill();
    g.beginFill(0x8D5A34);
    g.drawRect(x - 1 * s, y - 26 * s, 2 * s, 20 * s);
    g.endFill();
    g.beginFill(0x174E2C);
    g.drawCircle(x, y - 64 * s, 20 * s);
    g.drawCircle(x - 18 * s, y - 46 * s, 16 * s);
    g.drawCircle(x + 18 * s, y - 44 * s, 17 * s);
    g.drawCircle(x, y - 40 * s, 18 * s);
    g.endFill();
    g.beginFill(0x2C7A40);
    g.drawCircle(x - 8 * s, y - 70 * s, 14 * s);
    g.drawCircle(x + 10 * s, y - 56 * s, 13 * s);
    g.drawCircle(x - 14 * s, y - 50 * s, 11 * s);
    g.drawCircle(x + 2 * s, y - 42 * s, 12 * s);
    g.endFill();
    g.beginFill(0x5EAA58);
    g.drawCircle(x - 10 * s, y - 74 * s, 7 * s);
    g.drawCircle(x + 6 * s, y - 62 * s, 5 * s);
    g.drawCircle(x - 16 * s, y - 54 * s, 4 * s);
    g.endFill();
    g.beginFill(0xB6E09A);
    g.drawCircle(x - 12 * s, y - 78 * s, 2.4 * s);
    g.drawCircle(x + 2 * s, y - 66 * s, 1.8 * s);
    g.drawCircle(x + 14 * s, y - 50 * s, 1.6 * s);
    g.endFill();
}

function rock(g, x, y, scale) {
    var s = scale || 1;
    ink(g);
    g.beginFill(0x234E30);
    g.drawEllipse(x + 2 * s, y + 7 * s, 20 * s, 7 * s);
    g.endFill();
    g.beginFill(0x4E4944);
    g.drawEllipse(x + 2 * s, y + 2 * s, 18 * s, 12 * s);
    g.endFill();
    g.beginFill(0x6E6860);
    g.drawEllipse(x - 2 * s, y - 1 * s, 14 * s, 9 * s);
    g.endFill();
    g.beginFill(0x8A837A);
    g.drawEllipse(x - 6 * s, y - 4 * s, 8 * s, 5 * s);
    g.endFill();
    g.beginFill(0xC2BBB2);
    g.drawEllipse(x - 8 * s, y - 6 * s, 3.5 * s, 2 * s);
    g.endFill();
    if (g.lineStyle) g.lineStyle(2, 0x3A342E, 1);
    g.moveTo(x - 4 * s, y - 5 * s);
    g.lineTo(x, y - 1 * s);
    g.lineTo(x + 5 * s, y + 3 * s);
    ink(g);
    g.beginFill(0x5A554E);
    g.drawEllipse(x + 16 * s, y + 4 * s, 8 * s, 5 * s);
    g.endFill();
    g.beginFill(0x7C756C);
    g.drawEllipse(x + 14 * s, y + 2 * s, 4 * s, 2.4 * s);
    g.endFill();
}

function onPath(x) {
    var lane;
    for (lane = 0; lane < 3; lane++) {
        if (Math.abs(x - laneX(lane)) < 108) return true;
    }
    return false;
}

function torch(g, x, y) {
    ink(g);
    g.beginFill(0x5C3A22);
    g.drawRoundedRect(x - 3, y, 6, 22, 2);
    g.endFill();
    g.beginFill(0xE25822);
    g.drawEllipse(x, y - 6, 9, 12);
    g.endFill();
    g.beginFill(0xFFD15A);
    g.drawEllipse(x, y - 4, 4, 7);
    g.endFill();
}

function drawKeep(g) {
    ink(g);
    g.beginFill(0x6A4428);
    g.drawRoundedRect(36, 512, 1208, 92, 12);
    g.endFill();
    var x;
    for (x = 48; x < 1210; x += 36) {
        g.beginFill(x % 72 === 48 ? 0xC48A48 : 0xA87438);
        g.drawRoundedRect(x, 524, 28, 72, 4);
        g.endFill();
        g.beginFill(0xE2B06A);
        g.drawRect(x, 524, 28, 7);
        g.endFill();
    }
    for (x = 58; x < 1200; x += 58) {
        g.beginFill(0xD29A58);
        g.drawRoundedRect(x, 490, 28, 26, 4);
        g.endFill();
        g.beginFill(0xF0C888);
        g.drawRect(x, 490, 28, 5);
        g.endFill();
    }
    g.beginFill(0x4A301C);
    g.drawRoundedRect(548, 498, 184, 106, 18);
    g.endFill();
    g.beginFill(0x8A5A32);
    g.drawRoundedRect(560, 508, 160, 96, 16);
    g.endFill();
    g.beginFill(0x2A1A12);
    g.drawCircle(640, 568, 34);
    g.endFill();
    g.beginFill(0x6A4428);
    g.drawRect(632, 548, 16, 52);
    g.endFill();
    g.beginFill(0xE2B06A);
    for (x = 568; x <= 696; x += 32) g.drawCircle(x, 528, 4);
    g.endFill();
    torch(g, 250, 500);
    torch(g, 1030, 500);
}

function drawUnit(g, x, y, kind) {
    var cape = 0xD24A42;
    var tunic = 0xC5D0D6;
    var scale = 1;
    var weapon = 'spear';
    if (kind === 'runner') { cape = 0x6E4E38; tunic = 0x8A6848; scale = 0.88; weapon = 'blade'; }
    if (kind === 'brute') { cape = 0x8E2E32; tunic = 0x6E6A74; scale = 1.22; weapon = 'club'; }
    if (kind === 'boss') { cape = 0x6E3C90; tunic = 0x3C3548; scale = 1.3; weapon = 'axe'; }
    if (kind === 'archer' || kind === 'hero') { cape = 0x2E6FD6; tunic = 0xF0C14A; weapon = 'bow'; }
    var s = scale;
    ink(g);
    g.beginFill(0x1E5A30);
    g.drawEllipse(x, y + 2, 16 * s, 6);
    g.endFill();
    g.beginFill(0x3A2C24);
    g.moveTo(x - 18 * s, y - 46 * s);
    g.lineTo(x + 18 * s, y - 46 * s);
    g.lineTo(x + 26 * s, y - 8 * s);
    g.lineTo(x - 26 * s, y - 8 * s);
    g.endFill();
    g.beginFill(cape);
    g.moveTo(x - 15 * s, y - 44 * s);
    g.lineTo(x + 15 * s, y - 44 * s);
    g.lineTo(x + 22 * s, y - 10 * s);
    g.lineTo(x - 22 * s, y - 10 * s);
    g.endFill();
    g.beginFill(0x3A2C24);
    g.drawRoundedRect(x - 12 * s, y - 16 * s, 8 * s, 16 * s, 3);
    g.drawRoundedRect(x + 4 * s, y - 16 * s, 8 * s, 16 * s, 3);
    g.endFill();
    g.beginFill(0x241810);
    g.drawRoundedRect(x - 14 * s, y - 4, 10 * s, 6, 2);
    g.drawRoundedRect(x + 4 * s, y - 4, 10 * s, 6, 2);
    g.endFill();
    g.beginFill(0x3A2C24);
    g.drawRoundedRect(x - 14 * s, y - 46 * s, 28 * s, 32 * s, 8);
    g.endFill();
    g.beginFill(tunic);
    g.drawRoundedRect(x - 12 * s, y - 44 * s, 24 * s, 28 * s, 7);
    g.endFill();
    g.beginFill(0xF4E2B0);
    g.drawRect(x - 2 * s, y - 42 * s, 4 * s, 22 * s);
    g.endFill();
    g.beginFill(0xC48A20);
    g.drawRect(x - 10 * s, y - 24 * s, 20 * s, 4 * s);
    g.endFill();
    disc(g, x, y - 52 * s, 12 * s, 0xF2C496);
    g.beginFill(0xD5DEE6);
    g.drawCircle(x, y - 58 * s, 12 * s);
    g.endFill();
    g.beginFill(0xF2C496);
    g.drawEllipse(x, y - 48 * s, 7 * s, 5 * s);
    g.endFill();
    g.beginFill(0x2A2420);
    g.drawCircle(x - 3.5 * s, y - 54 * s, 1.5 * s);
    g.drawCircle(x + 3.5 * s, y - 54 * s, 1.5 * s);
    g.endFill();
    g.beginFill(0xFFFFFF);
    g.drawEllipse(x - 4 * s, y - 64 * s, 3.5 * s, 2 * s);
    g.endFill();
    if (kind === 'hero') {
        g.beginFill(0xF0C14A);
        g.drawRect(x - 11 * s, y - 68 * s, 22 * s, 4 * s);
        g.endFill();
        g.beginFill(0x6A4424);
        g.drawRoundedRect(x + 12 * s, y - 42 * s, 8 * s, 18 * s, 2);
        g.endFill();
        g.beginFill(0xE7EEF2);
        g.moveTo(x + 14 * s, y - 44 * s);
        g.lineTo(x + 18 * s, y - 54 * s);
        g.lineTo(x + 16 * s, y - 44 * s);
        g.moveTo(x + 17 * s, y - 44 * s);
        g.lineTo(x + 21 * s, y - 52 * s);
        g.lineTo(x + 19 * s, y - 44 * s);
        g.endFill();
    }
    if (kind === 'raider' || kind === 'runner') {
        g.beginFill(0x8E98A3);
        g.drawCircle(x - 20 * s, y - 30 * s, 8 * s);
        g.endFill();
        g.beginFill(0xC48A48);
        g.drawCircle(x - 20 * s, y - 30 * s, 4 * s);
        g.endFill();
    }
    if (kind === 'brute') {
        g.beginFill(0xEEF2F4);
        g.moveTo(x - 10 * s, y - 64 * s);
        g.lineTo(x - 20 * s, y - 84 * s);
        g.lineTo(x - 2 * s, y - 64 * s);
        g.moveTo(x + 10 * s, y - 64 * s);
        g.lineTo(x + 20 * s, y - 84 * s);
        g.lineTo(x + 2 * s, y - 64 * s);
        g.endFill();
    }
    if (kind === 'boss') {
        g.beginFill(0xF0C14A);
        g.moveTo(x - 10 * s, y - 66 * s);
        g.lineTo(x - 4 * s, y - 82 * s);
        g.lineTo(x + 2 * s, y - 66 * s);
        g.moveTo(x + 2 * s, y - 66 * s);
        g.lineTo(x + 10 * s, y - 86 * s);
        g.lineTo(x + 16 * s, y - 66 * s);
        g.endFill();
    }
    if (weapon !== 'blade' && weapon !== 'bow') {
        g.beginFill(0x3A2C24);
        g.moveTo(x - 24 * s, y - 46 * s);
        g.lineTo(x - 12 * s, y - 50 * s);
        g.lineTo(x - 8 * s, y - 24 * s);
        g.lineTo(x - 22 * s, y - 18 * s);
        g.endFill();
        g.beginFill(cape);
        g.moveTo(x - 22 * s, y - 44 * s);
        g.lineTo(x - 14 * s, y - 46 * s);
        g.lineTo(x - 11 * s, y - 26 * s);
        g.lineTo(x - 20 * s, y - 22 * s);
        g.endFill();
        disc(g, x - 17 * s, y - 34 * s, 3.2 * s, 0xF0C14A);
    }
    if (weapon === 'bow') {
        if (g.lineStyle) g.lineStyle(3, 0x6A4424, 1);
        g.moveTo(x - 6 * s, y - 58 * s);
        g.lineTo(x - 20 * s, y - 36 * s);
        g.lineTo(x - 6 * s, y - 14 * s);
        if (g.lineStyle) g.lineStyle(1, 0xF4EBD8, 1);
        g.moveTo(x - 6 * s, y - 54 * s);
        g.lineTo(x - 6 * s, y - 18 * s);
        ink(g);
        return;
    }
    var shaft = 0xA86A38;
    if (g.lineStyle) g.lineStyle(weapon === 'club' ? 5 : 3, shaft, 1);
    g.moveTo(x + 14 * s, y - (weapon === 'club' ? 62 : 74) * s);
    g.lineTo(x + 18 * s, y - 4 * s);
    ink(g);
    g.beginFill(weapon === 'club' ? 0x8A5A32 : 0xE7EEF2);
    if (weapon === 'axe') {
        g.moveTo(x + 8 * s, y - 70 * s);
        g.lineTo(x + 30 * s, y - 78 * s);
        g.lineTo(x + 26 * s, y - 58 * s);
        g.lineTo(x + 10 * s, y - 60 * s);
    } else if (weapon === 'blade') {
        g.moveTo(x + 12 * s, y - 40 * s);
        g.lineTo(x + 28 * s, y - 62 * s);
        g.lineTo(x + 22 * s, y - 36 * s);
    } else if (weapon === 'club') {
        g.drawCircle(x + 16 * s, y - 66 * s, 8 * s);
    } else {
        g.moveTo(x + 14 * s, y - 78 * s);
        g.lineTo(x + 24 * s, y - 64 * s);
        g.lineTo(x + 8 * s, y - 64 * s);
    }
    g.endFill();
}

function drawTower(g, x, y) {
    ink(g);
    g.beginFill(0x2E4A38);
    g.drawEllipse(x, y + 10, 30, 9);
    g.endFill();
    g.beginFill(0x5C6770);
    g.drawRoundedRect(x - 24, y - 36, 48, 46, 4);
    g.endFill();
    g.beginFill(0xC5CDD4);
    g.drawRect(x - 20, y - 30, 18, 10);
    g.drawRect(x + 2, y - 16, 18, 10);
    g.drawRect(x - 20, y - 2, 18, 8);
    g.endFill();
    g.beginFill(0x7C868F);
    g.drawRect(x - 20, y - 22, 18, 2);
    g.drawRect(x + 2, y - 8, 18, 2);
    g.endFill();
    g.beginFill(0x8E98A3);
    g.drawRect(x - 28, y - 46, 14, 14);
    g.drawRect(x - 8, y - 52, 16, 20);
    g.drawRect(x + 14, y - 46, 14, 14);
    g.endFill();
    g.beginFill(0xF4E2B0);
    g.drawRect(x - 28, y - 46, 14, 3);
    g.drawRect(x - 8, y - 52, 16, 3);
    g.drawRect(x + 14, y - 46, 14, 3);
    g.endFill();
    g.beginFill(0x2E6FD6);
    g.moveTo(x - 26, y - 52);
    g.lineTo(x, y - 78);
    g.lineTo(x + 26, y - 52);
    g.endFill();
    g.beginFill(0x6EA8F0);
    g.moveTo(x - 14, y - 52);
    g.lineTo(x, y - 70);
    g.lineTo(x + 14, y - 52);
    g.endFill();
    g.beginFill(0xF0C14A);
    g.drawCircle(x, y - 60, 3);
    g.endFill();
    g.beginFill(0x8A5A32);
    g.drawRect(x + 16, y - 70, 3, 18);
    g.endFill();
    g.beginFill(0xD24A42);
    g.moveTo(x + 19, y - 70);
    g.lineTo(x + 34, y - 64);
    g.lineTo(x + 19, y - 58);
    g.endFill();
    g.beginFill(0x241810);
    g.drawRoundedRect(x - 8, y - 18, 16, 22, 3);
    g.endFill();
    g.beginFill(0xF2C496);
    g.drawCircle(x + 18, y - 34, 6);
    g.endFill();
    g.beginFill(0xD5DEE6);
    g.drawCircle(x + 18, y - 38, 5);
    g.endFill();
    if (g.lineStyle) g.lineStyle(2, 0x6A4424, 1);
    g.moveTo(x + 24, y - 40);
    g.lineTo(x + 34, y - 28);
    g.lineTo(x + 24, y - 18);
    ink(g);
    g.beginFill(0xE7EEF2);
    g.moveTo(x + 32, y - 36);
    g.lineTo(x + 42, y - 30);
    g.lineTo(x + 32, y - 24);
    g.endFill();
}

function drawSpinCoin(g, x, y, spin) {
    var turn = Math.cos(spin);
    if (turn < 0) turn = -turn;
    if (turn < 0.22) turn = 0.22;
    var rx = 11 * turn;
    ink(g);
    g.beginFill(0x8A5A14);
    g.drawEllipse(x, y + 2, rx, 4.2);
    g.endFill();
    g.beginFill(0xF0C14A);
    g.drawEllipse(x, y, rx, 3.6);
    g.endFill();
    if (turn > 0.55) {
        g.beginFill(0xFFE9A0);
        g.drawEllipse(x - rx * 0.22, y - 1, rx * 0.32, 1.3);
        g.endFill();
    }
}

var DIGIT = [
    '111101101101111',
    '010110010010111',
    '111001111100111',
    '111001111001111',
    '101101111001001',
    '111100111001111',
    '111100111101111',
    '111001010010010',
    '111101111101111',
    '111101111001111'
];

function drawDigits(g, text, x, y) {
    var cell = 4;
    var gap = 3;
    var width = text.length * (3 * cell + gap) - gap;
    var left = Math.round(x - width / 2);
    var top = Math.round(y);
    ink(g);
    g.beginFill(0x1A120E);
    g.drawRoundedRect(left - 6, top - 4, width + 12, 5 * cell + 8, 4);
    g.endFill();
    g.beginFill(0xFFF6E1);
    var i;
    var row;
    var col;
    for (i = 0; i < text.length; i++) {
        var n = text.charCodeAt(i) - 48;
        if (n < 0 || n > 9) continue;
        var bits = DIGIT[n];
        for (row = 0; row < 5; row++) {
            for (col = 0; col < 3; col++) {
                if (bits.charAt(row * 3 + col) === '1') {
                    g.drawRect(left + i * (3 * cell + gap) + col * cell, top + row * cell, cell - 1, cell - 1);
                }
            }
        }
    }
    g.endFill();
}

function drawHealth(g, enemy) {
    var lift = 96;
    if (enemy.kind === 'runner') lift = 88;
    if (enemy.kind === 'brute') lift = 112;
    if (enemy.kind === 'boss') lift = 128;
    var hp = enemy.maxHp ? enemy.hp / enemy.maxHp : 0;
    if (hp < 0) hp = 0;
    if (hp > 1) hp = 1;
    var shown = enemy.hp;
    if (shown < 0) shown = 0;
    var top = enemy.y - lift;
    var barW = 52;
    var barY = top + 32;
    ink(g);
    g.beginFill(0x1A120E);
    g.drawRoundedRect(enemy.x - barW / 2 - 2, barY - 2, barW + 4, 12, 4);
    g.endFill();
    g.beginFill(hp > 0.5 ? 0x7BD36A : (hp > 0.25 ? 0xF0C14A : 0xE24B4B));
    g.drawRoundedRect(enemy.x - barW / 2, barY, barW * hp, 8, 3);
    g.endFill();
    drawDigits(g, String(shown), enemy.x, top);
}

function drawShot(g, x, y, vx, vy) {
    var dist = Math.sqrt((vx || 0) * (vx || 0) + (vy || 0) * (vy || 0));
    var dx = dist ? vx / dist : 0;
    var dy = dist ? vy / dist : -1;
    var px = -dy;
    var py = dx;
    if (g.lineStyle) g.lineStyle(3, 0xA86A38, 1);
    g.moveTo(x - dx * 14, y - dy * 14);
    g.lineTo(x + dx * 8, y + dy * 8);
    ink(g);
    g.beginFill(0xE7EEF2);
    g.moveTo(x + dx * 16, y + dy * 16);
    g.lineTo(x + dx * 4 + px * 5, y + dy * 4 + py * 5);
    g.lineTo(x + dx * 4 - px * 5, y + dy * 4 - py * 5);
    g.endFill();
}

function drawRoute(g) {
    var pts = Game.PATH;
    var i;
    if (!pts || !pts.length) return;
    if (g.lineStyle) g.lineStyle(78, 0xC4A06C, 1);
    g.moveTo(pts[0].x, pts[0].y);
    for (i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    if (g.lineStyle) g.lineStyle(54, 0xE8C48A, 1);
    g.moveTo(pts[0].x, pts[0].y);
    for (i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    if (g.lineStyle) g.lineStyle(16, 0xF6D7A6, 1);
    g.moveTo(pts[0].x, pts[0].y);
    for (i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    ink(g);
    var step = Game.pathLength / 8;
    var mark;
    for (mark = step; mark < Game.pathLength - 20; mark += step) {
        var at = Game.pointOnPath(mark);
        chevron(g, at.x, at.y);
    }
}

function drawMeter(g, ratio) {
    if (ratio < 0) ratio = 0;
    if (ratio > 1) ratio = 1;
    ink(g);
    g.beginFill(0x2A1A12);
    g.drawRoundedRect(36, 108, 250, 26, 8);
    g.endFill();
    g.beginFill(ratio > 0.35 ? 0x67C85A : 0xE24B4B);
    g.drawRoundedRect(40, 112, 242 * ratio, 18, 6);
    g.endFill();
    g.beginFill(0xF4E2B0);
    g.drawRect(40, 112, 242 * ratio, 4);
    g.endFill();
}

function crenel(g, x, y, w) {
    var i;
    for (i = 0; i < w; i += 16) {
        g.beginFill(0x9AA3AB);
        g.drawRect(x + i, y, 10, 14);
        g.endFill();
        g.beginFill(0xD5DBE0);
        g.drawRect(x + i, y, 10, 3);
        g.endFill();
    }
}

function towerBlock(g, x, y, w, h) {
    ink(g);
    g.beginFill(0x6A7380);
    g.drawRect(x, y, w, h);
    g.endFill();
    g.beginFill(0x8E98A3);
    g.drawRect(x + 3, y + 3, w - 6, h - 6);
    g.endFill();
    var row;
    var col;
    for (row = 0; row < h - 10; row += 18) {
        for (col = (row / 18) % 2 ? 8 : 0; col < w - 12; col += 22) {
            g.beginFill(0xB7C0C8);
            g.drawRect(x + 4 + col, y + 6 + row, 16, 8);
            g.endFill();
            g.beginFill(0x7C868F);
            g.drawRect(x + 4 + col, y + 12 + row, 16, 2);
            g.endFill();
        }
    }
}

function drawCastleCannon(g, x, y) {
    ink(g);
    g.beginFill(0x3A2C24);
    g.drawRoundedRect(x - 18, y - 12, 30, 24, 4);
    g.endFill();
    g.beginFill(0x5C6770);
    g.drawRoundedRect(x + 6, y - 7, 40, 14, 3);
    g.endFill();
    g.beginFill(0xC5D0D6);
    g.drawRect(x + 10, y - 5, 28, 3);
    g.endFill();
    g.beginFill(0x2A3340);
    g.drawCircle(x + 46, y, 4);
    g.endFill();
}

function drawFort(g, flash) {
    ink(g);
    towerBlock(g, 18, 176, 72, 250);
    towerBlock(g, 78, 230, 84, 196);
    crenel(g, 20, 164, 68);
    crenel(g, 82, 218, 76);
    g.beginFill(0x3A4550);
    g.moveTo(18, 164);
    g.lineTo(54, 118);
    g.lineTo(90, 164);
    g.endFill();
    g.beginFill(0x667484);
    g.moveTo(30, 164);
    g.lineTo(54, 134);
    g.lineTo(78, 164);
    g.endFill();
    g.beginFill(0xF0C14A);
    g.drawCircle(54, 146, 5);
    g.endFill();
    g.beginFill(flash ? 0xE24B4B : 0x1A120E);
    g.drawCircle(156, 352, 30);
    g.endFill();
    g.beginFill(0x8E98A3);
    g.drawCircle(156, 352, 34);
    g.endFill();
    g.beginFill(flash ? 0xE24B4B : 0x1A120E);
    g.drawCircle(156, 352, 24);
    g.endFill();
    g.beginFill(0x5C4632);
    g.drawRect(146, 332, 6, 44);
    g.drawRect(160, 332, 6, 44);
    g.drawRect(146, 346, 20, 4);
    g.endFill();
    g.beginFill(0xE2B06A);
    g.drawRect(168, 346, 22, 7);
    g.endFill();
    g.beginFill(0x24303A);
    g.drawRect(40, 240, 12, 26);
    g.drawRect(40, 300, 12, 26);
    g.drawRect(104, 268, 12, 22);
    g.endFill();
    g.beginFill(0x8A5A32);
    g.drawRect(50, 128, 4, 36);
    g.endFill();
    g.beginFill(0xD24A42);
    g.moveTo(54, 128);
    g.lineTo(86, 138);
    g.lineTo(54, 150);
    g.endFill();
    g.beginFill(0xF0C14A);
    g.drawRect(54, 136, 18, 3);
    g.endFill();
    if (flash) {
        ink(g);
        g.beginFill(0xFF8A80);
        g.drawCircle(156, 352, 40);
        g.endFill();
    }
}

function upArrow(g, x, y) {
    ink(g);
    g.beginFill(0x2E6FD6);
    g.moveTo(x, y - 14);
    g.lineTo(x + 9, y - 2);
    g.lineTo(x + 4, y - 2);
    g.lineTo(x + 4, y + 8);
    g.lineTo(x - 4, y + 8);
    g.lineTo(x - 4, y - 2);
    g.lineTo(x - 9, y - 2);
    g.endFill();
    g.beginFill(0xE8F2FF);
    g.moveTo(x, y - 10);
    g.lineTo(x + 4, y - 4);
    g.lineTo(x - 4, y - 4);
    g.endFill();
}

function drawBuildBox(g, x, y) {
    ink(g);
    g.beginFill(0x2A1A12);
    g.drawRoundedRect(x - 28, y - 4, 56, 34, 5);
    g.endFill();
    g.beginFill(0xC48A48);
    g.drawRoundedRect(x - 24, y - 28, 48, 36, 5);
    g.endFill();
    g.beginFill(0xE2B06A);
    g.drawRect(x - 24, y - 28, 48, 7);
    g.drawRect(x - 24, y - 12, 48, 5);
    g.endFill();
    g.beginFill(0xF0C14A);
    g.drawRect(x - 26, y - 20, 6, 6);
    g.drawRect(x + 20, y - 20, 6, 6);
    g.drawRect(x - 26, y + 2, 6, 6);
    g.drawRect(x + 20, y + 2, 6, 6);
    g.endFill();
    g.beginFill(0x6A4424);
    g.drawRect(x - 2, y - 28, 4, 36);
    g.endFill();
    upArrow(g, x - 12, y - 46);
    upArrow(g, x + 12, y - 46);
}

function drawWall(g, x, y) {
    ink(g);
    g.beginFill(0x2E4A38);
    g.drawEllipse(x, y + 14, 40, 9);
    g.endFill();
    g.beginFill(0x5C6770);
    g.drawRoundedRect(x - 40, y - 22, 80, 36, 3);
    g.endFill();
    g.beginFill(0xD5DBE0);
    g.drawRect(x - 36, y - 18, 22, 12);
    g.drawRect(x - 10, y - 4, 22, 12);
    g.drawRect(x + 14, y - 18, 22, 12);
    g.endFill();
    g.beginFill(0x8E98A3);
    g.drawRect(x - 36, y - 8, 22, 3);
    g.drawRect(x - 10, y + 6, 22, 3);
    g.drawRect(x + 14, y - 8, 22, 3);
    g.endFill();
    g.beginFill(0x7C868F);
    g.drawRect(x - 40, y - 40, 18, 22);
    g.drawRect(x - 16, y - 50, 18, 32);
    g.drawRect(x + 8, y - 44, 18, 26);
    g.drawRect(x + 26, y - 36, 14, 18);
    g.endFill();
    g.beginFill(0xF4E2B0);
    g.drawRect(x - 40, y - 40, 18, 4);
    g.drawRect(x - 16, y - 50, 18, 4);
    g.drawRect(x + 8, y - 44, 18, 4);
    g.drawRect(x + 26, y - 36, 14, 4);
    g.endFill();
    g.beginFill(0x6A4424);
    g.drawRoundedRect(x - 10, y - 16, 20, 26, 3);
    g.endFill();
    g.beginFill(0xE2B06A);
    g.drawCircle(x + 4, y - 4, 2);
    g.endFill();
    g.beginFill(0xE24B4B);
    g.moveTo(x - 28, y - 16);
    g.lineTo(x - 21, y - 10);
    g.lineTo(x - 28, y + 2);
    g.lineTo(x - 35, y - 10);
    g.endFill();
}

function spokeWheel(g, x, y) {
    g.beginFill(0x2A1A12);
    g.drawCircle(x, y, 16);
    g.endFill();
    g.beginFill(0xC48A48);
    g.drawCircle(x, y, 10);
    g.endFill();
    g.beginFill(0x6A4424);
    g.drawRect(x - 1, y - 9, 2, 18);
    g.drawRect(x - 9, y - 1, 18, 2);
    g.endFill();
    g.beginFill(0xF0C14A);
    g.drawCircle(x, y, 3);
    g.endFill();
}

function drawCannon(g, x, y) {
    ink(g);
    spokeWheel(g, x - 18, y + 16);
    spokeWheel(g, x + 16, y + 16);
    g.beginFill(0x6A4424);
    g.drawRoundedRect(x - 36, y - 2, 52, 16, 4);
    g.drawRoundedRect(x + 10, y + 4, 28, 8, 3);
    g.endFill();
    g.beginFill(0xE2B06A);
    g.drawRect(x - 30, y + 2, 40, 3);
    g.endFill();
    g.beginFill(0x3A4550);
    g.drawRoundedRect(x - 8, y - 32, 62, 22, 10);
    g.endFill();
    g.beginFill(0x1A120E);
    g.drawRoundedRect(x - 2, y - 28, 50, 14, 7);
    g.endFill();
    g.beginFill(0xC5D0D6);
    g.drawRect(x + 4, y - 26, 8, 10);
    g.drawRect(x + 20, y - 26, 8, 10);
    g.drawRect(x + 36, y - 26, 8, 10);
    g.endFill();
    g.beginFill(0xE7EEF2);
    g.drawCircle(x + 52, y - 21, 8);
    g.endFill();
    g.beginFill(0x2A3340);
    g.drawCircle(x + 54, y - 21, 4);
    g.endFill();
    g.beginFill(0x2A1A12);
    g.drawCircle(x - 30, y + 18, 5);
    g.drawCircle(x - 20, y + 22, 5);
    g.drawCircle(x - 26, y + 26, 5);
    g.endFill();
}

function drawBar(g, x, y, hp, max, w) {
    var ratio = max ? hp / max : 0;
    if (ratio < 0) ratio = 0;
    if (ratio > 1) ratio = 1;
    ink(g);
    g.beginFill(0x1A120E);
    g.drawRoundedRect(x - w / 2 - 2, y, w + 4, 12, 4);
    g.endFill();
    g.beginFill(ratio > 0.5 ? 0x7BD36A : (ratio > 0.25 ? 0xF0C14A : 0xE24B4B));
    g.drawRoundedRect(x - w / 2, y + 2, w * ratio, 8, 3);
    g.endFill();
}

function drawBolt(g, x, y, vx, vy) {
    var dist = Math.sqrt((vx || 0) * (vx || 0) + (vy || 0) * (vy || 0));
    var dx = dist ? vx / dist : 1;
    var dy = dist ? vy / dist : 0;
    if (g.lineStyle) g.lineStyle(4, 0x2A1A12, 1);
    g.moveTo(x - dx * 12, y - dy * 12);
    g.lineTo(x + dx * 4, y + dy * 4);
    ink(g);
    g.beginFill(0xE24B4B);
    g.drawCircle(x + dx * 8, y + dy * 8, 5);
    g.endFill();
}

function drawGoldCoin(g, x, y, r) {
    ink(g);
    g.beginFill(0xC47A12);
    g.drawCircle(x, y, r);
    g.endFill();
    g.beginFill(0xFFE082);
    g.drawCircle(x, y, Math.round(r * 0.72));
    g.endFill();
    g.beginFill(0xE8A317);
    g.drawCircle(x, y, Math.round(r * 0.28));
    g.endFill();
}

function drawOfferCard(g, box, cost, afford, upgrade) {
    ink(g);
    g.beginFill(afford ? 0xFFF8E6 : 0xC8BEB0);
    g.drawRoundedRect(box.x, box.y, box.w, box.h, 16);
    g.endFill();
    if (g.lineStyle) g.lineStyle(4, afford ? 0x3D7CC8 : 0x8A8074, 1);
    g.drawRoundedRect(box.x, box.y, box.w, box.h, 16);
    ink(g);
    var cx = box.x + box.w / 2;
    var cy = box.y + (upgrade ? 196 : 168);
    if (box.kind === 'archer') drawTower(g, cx, cy);
    if (box.kind === 'wall') drawWall(g, cx, cy);
    if (box.kind === 'ballista') drawCannon(g, cx, cy);
    if (upgrade && cost) {
        var coinY = box.y + 84;
        drawGoldCoin(g, box.x + 28, coinY, 16);
        drawGoldCoin(g, box.x + 54, coinY - 2, 12);
        drawGoldCoin(g, box.x + box.w - 28, coinY, 16);
        drawGoldCoin(g, box.x + box.w - 54, coinY - 2, 12);
    } else if (cost) {
        drawGoldCoin(g, cx - 42, box.y + 70, 12);
        drawDigits(g, String(cost), cx + 10, box.y + 58);
    }
}

function drawBuildMenu(g, state) {
    var built = state.buildAt >= 0 ? state.builds[state.buildAt] : null;
    ink(g);
    g.beginFill(0x3E2A14);
    g.drawRoundedRect(280, 168, 720, 340, 24);
    g.endFill();
    g.beginFill(0xF4E2B0);
    g.drawRoundedRect(296, 184, 688, 308, 18);
    g.endFill();
    if (built) {
        var cost = Game.upgradePrice(state, state.buildAt);
        var panel = {
            x: Game.UPGRADE_BOX.x,
            y: Game.UPGRADE_BOX.y,
            w: Game.UPGRADE_BOX.w,
            h: Game.UPGRADE_BOX.h,
            kind: built.kind
        };
        drawOfferCard(g, panel, cost, cost && state.gold >= cost, true);
        return;
    }
    var i;
    for (i = 0; i < Game.OFFERS.length; i++) {
        var box = Game.OFFERS[i];
        var price = Game.price(state, box.kind);
        drawOfferCard(g, box, price, price && state.gold >= price);
    }
}

function drawPulse(g, x, y) {
    var turn = (Date.now() % 800) / 800;
    var radius = 34 + Math.round(turn * 26);
    if (g.lineStyle) g.lineStyle(turn < 0.45 ? 5 : 3, 0xF0C14A, 1);
    g.drawCircle(x, y - 18, radius);
    ink(g);
}

function chevron(g, x, y) {
    ink(g);
    g.beginFill(0xE25B4A);
    g.moveTo(x, y + 7);
    g.lineTo(x + 7, y);
    g.lineTo(x, y + 3);
    g.lineTo(x - 7, y);
    g.endFill();
}

var QR_SITE = [
    '0000000000000000000000000000000',
    '0111111101111100110011011111110',
    '0100000101000001100000010000010',
    '0101110100011111100110010111010',
    '0101110101101000011011010111010',
    '0101110100100110000110010111010',
    '0100000100101101000011010000010',
    '0111111101010101010101011111110',
    '0000000001011011001101000000000',
    '0101101110101011011110010010110',
    '0100001011000100110011011100010',
    '0110010110101101100001001101100',
    '0001101011001111100111101100010',
    '0100011111001000001010000011000',
    '0000100011110110001110011001110',
    '0010100101101101000110101101110',
    '0110010000010110110100011100100',
    '0011001101000000100100100110100',
    '0000110001001110100001001011100',
    '0101101100110000110000101001000',
    '0000011000111100111100110001000',
    '0011001100111110111101111111000',
    '0000000001010011011101000111110',
    '0111111101100010011111010110100',
    '0100000101101000110101000110110',
    '0101110100101001101001111101100',
    '0101110101101011111111100110010',
    '0101110101100100011010001001010',
    '0100000100010000010001111010100',
    '0111111101110100100011100010100',
    '0000000000000000000000000000000'
];

function drawFigure(g, x, y, color, dress) {
    ink(g);
    g.beginFill(color);
    g.drawCircle(x, y - 54, 13);
    g.endFill();
    g.beginFill(color);
    if (dress) {
        g.drawRoundedRect(x - 14, y - 38, 28, 16, 8);
        g.endFill();
        g.beginFill(color);
        g.moveTo(x - 16, y - 24);
        g.lineTo(x + 16, y - 24);
        g.lineTo(x + 24, y + 14);
        g.lineTo(x - 24, y + 14);
        g.endFill();
        g.beginFill(color);
        g.drawRoundedRect(x - 12, y + 12, 8, 16, 3);
        g.drawRoundedRect(x + 4, y + 12, 8, 16, 3);
        g.endFill();
        return;
    }
    g.drawRoundedRect(x - 15, y - 38, 30, 34, 10);
    g.endFill();
    g.beginFill(color);
    g.drawRoundedRect(x - 13, y - 4, 9, 32, 4);
    g.drawRoundedRect(x + 4, y - 4, 9, 32, 4);
    g.endFill();
}

function drawSpsLogo(g, x, y, w, h) {
    ink(g);
    g.beginFill(0x050505);
    g.drawRoundedRect(x, y, w, h, 28);
    g.endFill();
    if (g.lineStyle) g.lineStyle(4, 0x1A1A1A, 1);
    g.drawRoundedRect(x, y, w, h, 28);
    ink(g);
    var marks = [
        { dress: false, color: 0xFFFFFF },
        { dress: true, color: 0xFFFFFF },
        { dress: false, color: 0x2196F3 },
        { dress: true, color: 0xF06292 },
        { dress: false, color: 0xFFFFFF },
        { dress: false, color: 0xFFFFFF }
    ];
    var gap = 68;
    var start = x + w / 2 - (marks.length - 1) * gap / 2;
    var i;
    for (i = 0; i < marks.length; i++) {
        drawFigure(g, start + i * gap, y + 300, marks[i].color, marks[i].dress);
    }
}

function drawQr(g, x, y, cell) {
    var n = QR_SITE.length;
    var pad = 16;
    ink(g);
    g.beginFill(0xFFFFFF);
    g.drawRoundedRect(x - pad, y - pad, n * cell + pad * 2, n * cell + pad * 2, 12);
    g.endFill();
    g.beginFill(0x111111);
    var row;
    var col;
    for (row = 0; row < n; row++) {
        for (col = 0; col < n; col++) {
            if (QR_SITE[row].charAt(col) === '1') g.drawRect(x + col * cell, y + row * cell, cell, cell);
        }
    }
    g.endFill();
}

function drawThanks(g) {
    ink(g);
    g.beginFill(0x071422);
    g.drawRect(0, 0, 1280, 720);
    g.endFill();
    g.beginFill(0x102033);
    g.drawRect(0, 0, 1280, 8);
    g.endFill();
    drawSpsLogo(g, 48, 78, 476, 470);
    drawQr(g, 776, 210, 7);
}

function drawScene(g, state) {
    ink(g);
    g.beginFill(0x67C85A);
    g.drawRect(0, 96, 1280, 520);
    g.endFill();
    g.beginFill(0x4EAE4C);
    g.drawEllipse(120, 170, 110, 40);
    g.drawEllipse(1040, 200, 130, 46);
    g.drawEllipse(620, 430, 90, 28);
    g.drawEllipse(300, 360, 70, 24);
    g.endFill();
    var row;
    var col;
    for (row = 0; row < 7; row++) {
        for (col = 0; col < 9; col++) {
            var gx = 24 + col * 146 + (row % 2) * 36;
            var gy = 128 + row * 62;
            if (!onPath(gx)) tuft(g, gx, gy);
        }
    }
    drawRoute(g);
    tree(g, 70, 180, 0.9);
    tree(g, 90, 500, 0.8);
    tree(g, 1260, 470, 0.85);
    tree(g, 1180, 500, 0.75);
    tree(g, 640, 130, 0.7);
    rock(g, 140, 500, 0.9);
    rock(g, 560, 500, 0.7);
    rock(g, 1000, 120, 0.65);
    rock(g, 1220, 400, 0.85);
    var ratio = state.keepMax ? state.keepHp / state.keepMax : 0;
    drawMeter(g, ratio);
    drawFort(g, state.hitFlash > 0);
    var a;
    var openPads = Game.padsOpen(state.level);
    for (a = 0; a < openPads; a++) {
        var pad = Game.PADS[a];
        var built = state.builds && state.builds[a];
        var canUpgrade = built && Game.upgradePrice(state, a) && state.gold >= Game.upgradePrice(state, a);
        if (canUpgrade) drawPulse(g, pad.x, pad.y);
        if (!built) drawBuildBox(g, pad.x, pad.y);
        else if (built.kind === 'archer') drawTower(g, pad.x, pad.y);
        else if (built.kind === 'wall') drawWall(g, pad.x, pad.y);
        else drawCannon(g, pad.x, pad.y);
        if (built && built.flash > 0) {
            ink(g);
            g.beginFill(0xFFE9A0);
            g.drawCircle(pad.x + (built.kind === 'ballista' ? 48 : 34), pad.y - 28, 7);
            g.endFill();
        }
        if (built) {
            drawBar(g, pad.x, pad.y - 96, built.hp, built.maxHp, 48);
            drawDigits(g, String(built.level || 1), pad.x + 34, pad.y - 70);
        }
    }
    drawUnit(g, state.heroX, state.heroY, 'hero');
    if (state.heroFlash > 0 && g.lineStyle) {
        g.lineStyle(4, 0xE24B4B, 1);
        g.drawCircle(state.heroX, state.heroY - 36, 36);
        ink(g);
    }
    drawBar(g, state.heroX, state.heroY - 96, state.heroHp, state.heroMax, 52);
    var e;
    var ordered = state.enemies.slice();
    ordered.sort(function (left, right) { return left.y - right.y; });
    for (e = 0; e < ordered.length; e++) {
        var enemy = ordered[e];
        drawUnit(g, enemy.x, enemy.y, enemy.kind);
        drawHealth(g, enemy);
    }
    var c;
    var p;
    var bits = [];
    for (c = 0; c < state.coins.length; c++) {
        var purse = state.coins[c];
        if (!purse.pieces) continue;
        for (p = 0; p < purse.pieces.length; p++) bits.push(purse.pieces[p]);
    }
    bits.sort(function (left, right) { return left.y - right.y; });
    for (p = 0; p < bits.length; p++) drawSpinCoin(g, bits[p].x, bits[p].y, bits[p].spin);
    var n;
    for (n = 0; n < state.arrows.length; n++) {
        var shot = state.arrows[n];
        var aimX = shot.lodged ? shot.dirX : shot.vx;
        var aimY = shot.lodged ? shot.dirY : shot.vy;
        drawShot(g, shot.x, shot.y, aimX, aimY);
    }
    var b;
    for (b = 0; b < state.bolts.length; b++) {
        var bolt = state.bolts[b];
        drawBolt(g, bolt.x, bolt.y, bolt.vx, bolt.vy);
    }
    if (state.buildAt >= 0 && state.phase === 'fight') drawBuildMenu(g, state);
    if (state.phase === 'level') {
        ink(g);
        g.beginFill(0xF4E2B0);
        g.drawRoundedRect(390, 250, 500, 84, 20);
        g.endFill();
        g.beginFill(0xFFF8E6);
        g.drawRoundedRect(402, 262, 476, 60, 16);
        g.endFill();
    }
}
