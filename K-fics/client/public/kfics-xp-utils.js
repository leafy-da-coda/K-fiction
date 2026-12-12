(function (root) {
  "use strict";
  function decimal(value) {
    var digits = String(value == null ? "0" : value).replace(/^\s+|\s+$/g, "");
    if (!/^[0-9]+$/.test(digits)) return "0";
    return digits.replace(/^0+(?=\d)/, "");
  }
  function addOne(value) {
    var digits = decimal(value), result = "", carry = 1, i, next;
    for (i = digits.length - 1; i >= 0 && carry; i--) {
      next = Number(digits.charAt(i)) + carry;
      result = String(next % 10) + result;
      carry = Math.floor(next / 10);
    }
    if (i >= 0) result = digits.substring(0, i + 1) + result;
    if (carry) result = String(carry) + result;
    return result || "1";
  }
  function level(value) {
    var digits = decimal(value);
    return addOne(digits.length > 2 ? digits.substring(0, digits.length - 2) : "0");
  }
  root.KficsXpUtils = { decimal: decimal, level: level };
}(typeof window !== "undefined" ? window : globalThis));
