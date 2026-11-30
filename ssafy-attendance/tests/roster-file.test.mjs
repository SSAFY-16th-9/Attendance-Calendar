import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { parseCsv, parseRoster, parseXlsx, rosterTemplate } from '../lib/roster-file.ts';

test('pasted rosters are read in either order, from sheet cells, commas or spaces, skipping the header', () => {
  assert.deepEqual(parseRoster('이름\t아이디\n홍길동\tgildong01\nchulsoo22, 김철수\n\n  이영희 young.h  '), [
    { name: '홍길동', username: 'gildong01' },
    { name: '김철수', username: 'chulsoo22' },
    { name: '이영희', username: 'young.h' },
  ]);
  assert.deepEqual(parseRoster('홍길동'), [{ name: '홍길동', username: '' }]);
});

test('CSV files with quotes, a BOM-free header and Windows line endings are read', () => {
  assert.deepEqual(parseCsv('이름,아이디\r\n"홍길동",gildong01\r\n김철수,"chulsoo22"\r\n'), [
    { name: '홍길동', username: 'gildong01' },
    { name: '김철수', username: 'chulsoo22' },
  ]);
});

test('the downloaded template reads back as a header-only roster', () => {
  assert.deepEqual(parseXlsx(rosterTemplate()), []);
});

// A workbook shaped like one Excel saves: shared strings, a number cell and a gap column.
function excelLike() {
  const xml = s => strToU8('<?xml version="1.0" encoding="UTF-8"?>' + s);
  return zipSync({
    'xl/workbook.xml': xml('<workbook xmlns:r="r"><sheets><sheet name="명단" sheetId="1" r:id="rId5"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': xml('<Relationships><Relationship Id="rId5" Type="t" Target="/xl/worksheets/sheet7.xml"/></Relationships>'),
    'xl/sharedStrings.xml': xml('<sst><si><t>이름</t></si><si><t>아이디</t></si><si><r><t>홍</t></r><r><t>길동</t></r></si><si><t>gildong01</t></si><si><t>김&amp;철수</t></si></sst>'),
    'xl/worksheets/sheet7.xml': xml('<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>' +
      '<row r="3"><c r="A3" t="s"><v>4</v></c><c r="C3"><v>20230001</v></c></row>' +
      '<row r="4"><c r="A4" t="inlineStr"><is><t>이영희</t></is></c><c r="B4" t="str"><v>young.h</v></c></row>' +
      '</sheetData></worksheet>'),
  });
}

test('Excel workbooks are read through shared strings, inline strings, numbers and the first sheet', () => {
  assert.deepEqual(parseXlsx(excelLike()), [
    { name: '홍길동', username: 'gildong01' },
    { name: '김&철수', username: '20230001' },
    { name: '이영희', username: 'young.h' },
  ]);
});
