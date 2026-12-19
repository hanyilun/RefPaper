import assert from 'node:assert/strict';
import test from 'node:test';
import { clearWorkspace, placePaper } from '../public/desk.js';

test('fit centers between the left stack and the context paper, with a six pixel gutter', () => {
  const sheets = [
    {x:20,y:20,width:260,height:300},
    {x:20,y:342,width:260,height:348},
    {x:1100,y:20,width:280,height:355},
  ];
  const room = {x:286,y:0,width:808,height:710};
  assert.deepEqual(clearWorkspace(1400,710,sheets),room);
  assert.deepEqual(clearWorkspace(1400,710,sheets.reverse()),room);
});

test('fit can use the space underneath a row of folded titles', () => {
  const tabs = [8,138,268].map(x => ({x,y:8,width:114,height:42}));
  assert.deepEqual(clearWorkspace(390,620,tabs),{x:0,y:56,width:390,height:564});
});

test('overlapping papers, hidden papers and very small windows keep a usable camera', () => {
  const sheet = {x:0,y:0,width:300,height:140};
  assert.deepEqual(clearWorkspace(300,450,[sheet,{...sheet,y:78}]),{x:0,y:224,width:300,height:226});
  assert.deepEqual(clearWorkspace(300,450,[{...sheet,height:0}]),{x:0,y:0,width:300,height:450});
  assert.deepEqual(clearWorkspace(140,130,[sheet]),{x:0,y:0,width:140,height:130});
});

test('saved positions track the available travel and stay within the desk on resize', () => {
  const paper = {width:260,height:330};
  assert.deepEqual(placePaper(1400,800,paper,{x:1,y:0},20),{x:1120,y:20});
  assert.deepEqual(placePaper(640,540,paper,{x:.5,y:.25},8),{x:190,y:139});
  assert.equal(placePaper(640,540,{...paper,height:42},{x:.5,y:.25},8).y,139);
  assert.deepEqual(placePaper(360,370,paper,{x:-1,y:4},8),{x:8,y:32});
  assert.deepEqual(placePaper(300,220,paper,{x:.5,y:1},10),{x:20,y:10});
});
