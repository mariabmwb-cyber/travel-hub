/* eslint-disable @typescript-eslint/no-require-imports -- Synthetic shared Chromium adapter. */
module.exports = async function itineraryImports({ call, evaluate, until, pause, server, work, fs, assert, genericSaved }) {
  const path = require('node:path');
  const click = text => evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)}).click()`);
  const set = (selector, value) => evaluate(`const x=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,${JSON.stringify(value)});x.dispatchEvent(new Event('input',{bubbles:true}))`);
  const label = (name, value) => evaluate(`const x=[...document.querySelectorAll('dialog label')].find(x=>x.textContent.startsWith(${JSON.stringify(name)})).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,${JSON.stringify(value)});x.dispatchEvent(new Event('input',{bubbles:true}))`);
  const search = async text => { await set('input[placeholder^="Aegean"]', text); await pause(30); await evaluate(`document.querySelector('section[aria-label="Search Gmail for this trip"] button[type=submit]').click()`); await until(async () => evaluate(`document.querySelectorAll('section[aria-label="Search Gmail for this trip"] article').length===1&&!document.querySelector('section[aria-label="Search Gmail for this trip"] button[type=submit]').disabled`), 'Generic email search did not settle'); };
  for (const width of [1280, 375, 390]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 960, deviceScaleFactor: 1, mobile: width < 500 });
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/trips/trip` });
    await until(async () => evaluate(`!!document.querySelector('[role=tablist]')`), 'Trip page did not load');
    assert.ok(await evaluate(`!!document.querySelector('svg[aria-label="Spain flag"]')`), 'Local SVG flag replaces country-code glyphs');
    await click('Add to trip ＋'); await click('Import from Gmail');
    for (const [kind, query] of [['activity', 'Activity'], ['ground', 'Train']]) {
      await search(`${query} test ${width}`);
      await evaluate(`document.querySelector('section[aria-label="Search Gmail for this trip"] article button').click()`);
      await until(async () => evaluate(`!!document.querySelector('dialog')?.open`), 'New kind did not open direct review');
      assert.equal(await evaluate(`document.querySelector('dialog label:has(select)').textContent.startsWith('Transport type')?document.querySelectorAll('dialog select')[1].value:document.querySelector('dialog select').value`), 'trip', 'Current trip preselected');
      assert.equal(await evaluate(`document.querySelector('dialog input[type=date]').value`), kind === 'activity' ? '2028-01-14' : '2028-01-15');
      assert.ok(await evaluate(`!!document.querySelector('dialog a[target="_blank"]')`), 'Original Gmail source is accessible');
      if (kind === 'activity') { await label('Event name', `Reviewed concert ${width}`); await label('Event date', '2028-01-20'); await pause(30); assert.ok(await evaluate(`document.querySelector('dialog').textContent.includes('outside your trip dates')`), 'Date warning is non-blocking'); }
      await evaluate(`document.querySelector('dialog input[type=checkbox]').click()`); await pause(30);
      const count = genericSaved.length;
      await evaluate(`document.querySelector('dialog button[type=submit]').click()`);
      await until(async () => evaluate(`!document.querySelector('dialog')&&document.querySelector('section[aria-label="Search Gmail for this trip"]').textContent.includes('Already imported')`), 'Generic import did not persist status');
      assert.equal(genericSaved.length, count + 1, 'Only one booking row per import');
      const stored = genericSaved.at(-1); assert.equal(stored.source_type, 'gmail'); assert.equal(stored.trip_id, 'trip'); assert.equal(stored.source_url, 'https://mail.google.com/mail/u/0/#all/fedcba'); assert.equal(stored.start_at, null);
      await search(`${query} test ${width}`); await until(async () => evaluate(`document.querySelector('section[aria-label="Search Gmail for this trip"]').textContent.includes('Already imported')`), 'Reloaded imported status missing');
      await evaluate(`document.querySelector('section[aria-label="Search Gmail for this trip"] article button').click()`); await pause(30); assert.equal(await evaluate(`!!document.querySelector('dialog')`), false, 'Saved booking is not offered again'); assert.equal(genericSaved.length, count + 1);
    }
    for (const [type, choice] of [['Manual activity', 'Activity or event'], ['Manual transport', 'Ground transport']]) {
      await search(`${type} test ${width}`); await evaluate(`document.querySelector('section[aria-label="Search Gmail for this trip"] article button').click()`); await click(choice);
      await until(async () => evaluate(`!!document.querySelector('dialog')?.open`), 'Manual new type review missing');
      await evaluate(`document.querySelector('dialog input[type=checkbox]').click()`); await pause(30); await evaluate(`document.querySelector('dialog button[type=submit]').click()`);
      await until(async () => evaluate(`!!document.querySelector('dialog [role=alert]')`), 'Required fields not validated');
      if (type === 'Manual activity') await label('Event name', `Museum entry ${width}`); else { await label('Departure location', 'Example Airport'); await label('Arrival location', 'Example Hotel'); assert.equal(await evaluate(`document.querySelector('dialog select').value`), 'other', 'No operator or transport type guessed'); }
      await label(type === 'Manual activity' ? 'Event date' : 'Departure date', '2028-01-16'); await pause(30); await evaluate(`document.querySelector('dialog input[type=checkbox]').click()`); await pause(30);
      assert.ok(await evaluate(`document.querySelector('dialog .booking-review-body').scrollWidth<=document.querySelector('dialog .booking-review-body').clientWidth&&document.querySelector('dialog footer').getBoundingClientRect().bottom<=innerHeight`), 'Save actions and fields fit');
      fs.writeFileSync(path.join(work, `import-${type === 'Manual activity' ? 'activity' : 'transport'}-${width}.png`), Buffer.from((await call('Page.captureScreenshot')).data, 'base64'));
      await evaluate(`document.querySelector('dialog button[type=submit]').click()`); await until(async () => evaluate(`!document.querySelector('dialog')`), 'Manual import failed');
      const metadata = require('../lib/itinerary-booking.ts').readItineraryBooking(genericSaved.at(-1).notes); assert.equal(metadata.startTime, ''); assert.equal(metadata.endTime, ''); assert.equal(genericSaved.at(-1).price, null);
    }
    await click('Close search');
    await evaluate(`[...document.querySelectorAll('.planner-essential button')].find(x=>x.textContent.includes('Activities')).click()`); await until(async () => evaluate(`document.activeElement?.id==='bookings-activities'`), 'Essentials does not navigate to activity details');
    assert.ok(await evaluate(`document.getElementById('bookings-activities').textContent.includes(${JSON.stringify('Reviewed concert ' + width)})&&document.getElementById('bookings-ground').textContent.includes('Milan Centrale')`), 'New imports are grouped in the correct sections');
    assert.ok(await evaluate(`!document.body.textContent.includes('BOOKING_DETAILS_V1')&&!document.body.textContent.includes('GMAIL_IMPORT_V1')`), 'Technical metadata remains hidden');
    const edit = `const row=[...document.querySelectorAll('#bookings-activities article')].find(x=>x.textContent.includes(${JSON.stringify('Reviewed concert ' + width)}));[...row.querySelectorAll('button')].find(x=>x.textContent==='Edit').click()`;
    await evaluate(edit); await until(async () => evaluate(`!!document.querySelector('dialog')?.open`), 'Imported activity cannot be edited');
    await label('Event name', `Edited concert ${width}`); await evaluate(`document.querySelector('dialog button[type=submit]').click()`); await until(async () => evaluate(`!document.querySelector('dialog')&&document.body.textContent.includes(${JSON.stringify('Edited concert ' + width)})`), 'Activity update failed');
    const row = genericSaved.find(row => row.title === `Edited concert ${width}`); assert.ok(row.notes.includes('GMAIL_IMPORT_V1')); assert.ok(row.source_item_id.startsWith('activity:'));
    await click('Itinerary'); assert.ok(await evaluate(`document.querySelector('[role=tabpanel]').textContent.includes('Wednesday')||document.querySelector('[role=tabpanel]').textContent.includes('Friday')`), 'Weekday headings missing');
    await evaluate(`[...document.querySelectorAll('.planner-schedule-row button')].find(x=>x.textContent.includes(${JSON.stringify('Edited concert ' + width)})).click()`); await until(async () => evaluate(`document.activeElement?.id?.startsWith('booking-')`), 'Itinerary entry does not open its booking');
    console.log(`PASS new Gmail imports ${width}px: synthetic activity/train assistance, manual completion, validation, date warning, persistence, duplicate protection, source links, categories, details navigation and editing`);
  }
};
