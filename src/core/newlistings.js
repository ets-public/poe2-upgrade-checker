'use strict';

// Which listings of a search are new since the last check. The trade site hands over at most 100
// listings: when there are more, one that sells lets an old one from further down into the hundred,
// and that one was listed long ago. The date it was listed tells them apart.
const PAGE = 100;
const SLACK = 2 * 60000; // the trade site shows a listing a moment after its date

// prev: the ids seen at the last check -> true when ids alone can't say what's new
const cutOff = (prev) => Array.isArray(prev) && prev.length >= PAGE;

// raw: fetched listings; since: when the last check ran. No readable date: counted as new.
function listedSince(raw, since) {
  if (!(since > 0)) return raw.slice();
  return raw.filter((x) => {
    const at = Date.parse((x && x.listing && x.listing.indexed) || '');
    return !Number.isFinite(at) || at >= since - SLACK;
  });
}

module.exports = { PAGE, cutOff, listedSince };
