'use strict';
const jibo = require('jibo');
const BeSkill = require('@be/be-framework').BeSkill;
const createCastleAttackSkill = require('./screen');

const STORE_KEY = 'castleattack.jibo.state.v1';
const OLD_KEY = 'arrowkeep.jibo.state.v1';

function loadState() {
    try {
        var raw = global.localStorage.getItem(STORE_KEY) || global.localStorage.getItem(OLD_KEY);
        return JSON.parse(raw) || {};
    }
    catch (e) { return {}; }
}

function saveState(state) {
    try { global.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
}

module.exports = createCastleAttackSkill({
    BeSkill: BeSkill,
    jibo: jibo,
    loadState: loadState,
    saveState: saveState,
    speak: function (skill, text) {
        try {
            if (skill.speaking) return;
            skill.speaking = true;
            Promise.resolve(jibo.tts.speak(text)).catch(function () {}).then(function () {
                skill.speaking = false;
            });
        } catch (e) { skill.speaking = false; }
    },
    stopSpeech: function (skill) {
        if (!skill.speaking) return Promise.resolve();
        skill.speaking = false;
        try { return Promise.resolve(jibo.tts.stop()).catch(function () {}); }
        catch (e) { return Promise.resolve(); }
    }
});
