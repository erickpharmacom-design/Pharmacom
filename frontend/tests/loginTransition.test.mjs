import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const loginPage = await fs.readFile(path.resolve('src/pages/auth/LoginPage.tsx'), 'utf8');
const globalStyles = await fs.readFile(path.resolve('src/styles/global.css'), 'utf8');

test('keeps the transition video mounted and chooses an explicit desktop or mobile asset', () => {
  assert.match(loginPage, /const transitionVideoSource = isMobileViewport \? mobileLoginTransitionVideo : loginTransitionVideo;/);
  assert.match(loginPage, /ref=\{transitionVideoRef\}[\s\S]*src=\{transitionVideoSource\}/);
  assert.doesNotMatch(loginPage, /\{transitioning && \(/);
});

test('never exposes the Pharmacom logo as a transition-video poster', () => {
  assert.doesNotMatch(loginPage, /poster=\{pharmacomLabsLogo\}/);
});

test('shows the video overlay immediately instead of fading through the login page', () => {
  assert.doesNotMatch(globalStyles, /animation:\s*login-hub-transition-in/);
  assert.match(globalStyles, /\.login-hub-transition\.is-visible\s*\{[\s\S]*opacity:\s*1;/);
});
