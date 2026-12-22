// Stand-ins for java.time, SimpleDateFormat, Calendar, TimeZone and TimeCategory. Included when the source uses one.
if (!D$.$time) (function(D){
  D.$time = 1;
  var R = D.$r, J = D.J, str = R.str, slice = R.slice, isArr = Array.isArray, pad = R.pad, raise = R.raise, epochDay = R.epochDay, own = Object.prototype.hasOwnProperty;
  var BIL = 1e9, DAY = 86400;
  function trunc(x){ return Math.trunc(x) || 0; }   // never -0
  function mod(a, b){ return (a % b + b) % b; }
  function leap(y){ return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0); }
  function monthDays(y, m){ return m === 2 ? (leap(y) ? 29 : 28) : m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31; }
  function civil(z){ z += 719468; var era = Math.floor(z / 146097), doe = z - era * 146097, yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365),
      doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153), m = mp < 10 ? mp + 3 : mp - 9;
    return new LocalDate(yoe + era * 400 + (m <= 2 ? 1 : 0), m, doy - Math.floor((153 * mp + 2) / 5) + 1); }
  function range(name, lo, hi, v){ v = Number(v); if (!(v >= lo && v <= (hi === '28/31' ? 31 : hi === '365/366' ? 366 : hi))) raise('DateTimeException', 'Invalid value for ' + name + ' (valid values ' + lo + ' - ' + hi + '): ' + v); return v; }
  function sign(x){ return x < 0 ? -1 : x > 0 ? 1 : 0; }
  // Methods written as name lists: each(names, function(name, index))
  function each(names, f){ names.split(' ').forEach(f); }

  // ---- Constants that behave as Java enums
  class Const { constructor(n, i, t){ this.$n = n; this.$i = i; if (t) this.$t8 = t; } name(){ return this.$n; } ordinal(){ return this.$i; } toString(){ return this.$t8 || this.$n; }
    compareTo(o){ return this.$i - o.$i; } equals(o){ return this === o; } hashCode(){ return D.hash(this.$n); } }
  function constants(C, names, texts){ var all = names.map(function(n, i){ return C[n] = new C(n, i, texts && texts[i]); }); C.$gsEnum = true; C.values = function(){ return all.slice(); };
    C.valueOf = function(n){ if (!own.call(C, n) || !(C[n] instanceof C)) raise('IllegalArgumentException', 'No enum constant ' + C.name + '.' + n); return C[n]; }; return C; }
  // DayOfWeek and Month: a cycle of numbered constants
  class Cycle extends Const { getValue(){ return this.$i + 1; } plus(n){ var a = this.constructor.values(); return a[mod(this.$i + n, a.length)]; } minus(n){ return this.plus(-n); } next(){ return this.plus(1); } previous(){ return this.plus(-1); }
    getDisplayName(style, l){ english(l); var t = this.$names[this.$i], n = style.name(); return n.indexOf('SHORT') === 0 ? t.slice(0, 3) : n.indexOf('NARROW') === 0 ? t.charAt(0) : t; } }
  class DayOfWeek extends Cycle { static of(n){ return DayOfWeek.values()[range('DayOfWeek', 1, 7, n) - 1]; } static from(t){ return t instanceof DayOfWeek ? t : t.getDayOfWeek(); } isWeekend(){ return this.$i > 4; } isWeekday(){ return this.$i < 5; } }
  DayOfWeek.prototype.$names = R.DAYS.slice(1).concat(R.DAYS[0]); constants(DayOfWeek, DayOfWeek.prototype.$names.map(function(n){ return n.toUpperCase(); }));
  class Month extends Cycle { static of(n){ return Month.values()[range('MonthOfYear', 1, 12, n) - 1]; } static from(t){ return t instanceof Month ? t : t.getMonth(); }
    length(l){ return monthDays(l ? 2000 : 2001, this.$i + 1); } maxLength(){ return this.length(true); } minLength(){ return this.length(false); } firstMonthOfQuarter(){ return Month.values()[this.$i - this.$i % 3]; }
    leftShift(x){ return x instanceof Year ? YearMonth.of(x.$yr, this) : MonthDay.of(this, x); } }
  Month.prototype.$names = R.MONTHS; constants(Month, R.MONTHS.map(function(n){ return n.toUpperCase(); }));
  class TextStyle extends Const {} constants(TextStyle, ['FULL', 'FULL_STANDALONE', 'SHORT', 'SHORT_STANDALONE', 'NARROW', 'NARROW_STANDALONE']);
  class FormatStyle extends Const {} constants(FormatStyle, ['FULL', 'LONG', 'MEDIUM', 'SHORT']);
  function monthNo(m){ return m instanceof Month ? m.$i + 1 : range('MonthOfYear', 1, 12, m); }

  // Names of months and days are English. Another language is refused rather than printed in English.
  class Locale { constructor(l, c){ this.$tag = l + (c ? '-' + c : ''); } getLanguage(){ return this.$tag.split('-')[0]; } getCountry(){ return this.$tag.split('-')[1] || ''; } toLanguageTag(){ return this.$tag; } toString(){ return this.$tag.replace('-', '_'); }
    static of(l, c){ return new Locale(l, c); } static forLanguageTag(t){ return new Locale(t); } static getDefault(){ return Locale.US; } }
  each('ENGLISH=en US=en-US UK=en-GB CANADA=en-CA ROOT=en FRENCH=fr FRANCE=fr-FR GERMAN=de GERMANY=de-DE ITALIAN=it ITALY=it-IT JAPANESE=ja JAPAN=ja-JP CHINESE=zh CHINA=zh-CN KOREAN=ko KOREA=ko-KR', function(x){ x = x.split('='); Locale[x[0]] = new Locale(x[1]); });
  function english(l){ if (l && l.$tag && l.getLanguage() !== 'en') raise('UnsupportedOperationException', 'GroovES writes dates in English only, not in ' + l); return l; }

  // ---- Units: a date unit counts days or months, a time unit is `per` parts of a second or `sec` seconds
  class ChronoUnit extends Const { between(a, b){ return a.until(b, this); } isDateBased(){ return !!(this.$days || this.$mon); } isTimeBased(){ return !this.isDateBased(); } getDuration(){ return this.$mon ? Duration.ofSeconds(this.$mon * 2629746) : Duration.of(1, this); } }
  constants(ChronoUnit, 'NANOS MICROS MILLIS SECONDS MINUTES HOURS HALF_DAYS DAYS WEEKS MONTHS YEARS DECADES CENTURIES MILLENNIA'.split(' '), 'Nanos Micros Millis Seconds Minutes Hours HalfDays Days Weeks Months Years Decades Centuries Millennia'.split(' '));
  each('NANOS=1e9 MICROS=1e6 MILLIS=1e3', function(x){ x = x.split('='); ChronoUnit[x[0]].$per = +x[1]; });
  each('SECONDS=1 MINUTES=60 HOURS=3600 HALF_DAYS=43200', function(x){ x = x.split('='); ChronoUnit[x[0]].$sec = +x[1]; });
  ChronoUnit.DAYS.$days = 1; ChronoUnit.WEEKS.$days = 7; each('MONTHS=1 YEARS=12 DECADES=120 CENTURIES=1200 MILLENNIA=12000', function(x){ x = x.split('='); ChronoUnit[x[0]].$mon = +x[1]; });
  var U = ChronoUnit;
  function noUnit(u){ raise('UnsupportedTemporalTypeException', 'Unsupported unit: ' + u); }
  // n of a time unit as [seconds, nanoseconds], both exact
  function amount(n, u){ if (u.$per) { var s = Math.floor(n / u.$per); return [s, (n - s * u.$per) * (BIL / u.$per)]; } return [n * (u.$sec || (u.$days ? u.$days * DAY : noUnit(u))), 0]; }
  // whole units in a span of seconds and nanoseconds
  function count(s, n, u){ if (s > 0 && n < 0) { s--; n += BIL; } else if (s < 0 && n > 0) { s++; n -= BIL; }
    return u.$per ? s * u.$per + trunc(n / (BIL / u.$per)) || 0 : trunc(s / u.$sec); }

  // ---- Fields, all worked out from what Temporal.$g answers: y M d H m s n off id
  class ChronoField extends Const {}
  var FIELDS = {
    NANO_OF_SECOND: function(g){ return g.n; }, NANO_OF_DAY: function(g){ return secOfDay(g) * BIL + g.n; }, MICRO_OF_SECOND: function(g){ return Math.floor(g.n / 1e3); }, MILLI_OF_SECOND: function(g){ return Math.floor(g.n / 1e6); }, MILLI_OF_DAY: function(g){ return secOfDay(g) * 1e3 + Math.floor(g.n / 1e6); },
    SECOND_OF_MINUTE: function(g){ return g.s; }, SECOND_OF_DAY: function(g){ return secOfDay(g); }, MINUTE_OF_HOUR: function(g){ return g.m; }, MINUTE_OF_DAY: function(g){ return g.H * 60 + g.m; }, HOUR_OF_AMPM: function(g){ return g.H % 12; }, CLOCK_HOUR_OF_AMPM: function(g){ return g.H % 12 || (g.H === undefined ? undefined : 12); },
    HOUR_OF_DAY: function(g){ return g.H; }, AMPM_OF_DAY: function(g){ return g.H < 12 ? 0 : g.H === undefined ? undefined : 1; }, DAY_OF_WEEK: function(g){ return isoDay(g); }, DAY_OF_MONTH: function(g){ return g.d; }, DAY_OF_YEAR: function(g){ return epochDay(g.y, g.M, g.d) - epochDay(g.y, 1, 1) + 1; },
    EPOCH_DAY: function(g){ return epochDay(g.y, g.M, g.d); }, ALIGNED_WEEK_OF_MONTH: function(g){ return Math.ceil(g.d / 7); }, MONTH_OF_YEAR: function(g){ return g.M; }, PROLEPTIC_MONTH: function(g){ return g.y * 12 + g.M - 1; }, YEAR_OF_ERA: function(g){ return g.y > 0 ? g.y : 1 - g.y; }, YEAR: function(g){ return g.y; }, ERA: function(g){ return g.y > 0 ? 1 : 0; },
    INSTANT_SECONDS: function(g){ return g.off === undefined ? undefined : epochDay(g.y, g.M, g.d) * DAY + secOfDay(g) - g.off; }, OFFSET_SECONDS: function(g){ return g.off; },
    QUARTER_OF_YEAR: function(g){ return Math.ceil(g.M / 3); }, DAY_OF_QUARTER: function(g){ return epochDay(g.y, g.M, g.d) - epochDay(g.y, g.M - (g.M - 1) % 3, 1) + 1; }, WEEK_OF_WEEK_BASED_YEAR: function(g){ return isoWeek(g)[1]; }, WEEK_BASED_YEAR: function(g){ return isoWeek(g)[0]; } };
  function secOfDay(g){ return g.H * 3600 + g.m * 60 + g.s; }
  function isoDay(g){ return R.weekday(epochDay(g.y, g.M, g.d)) || 7; }
  function isoWeek(g){ var e = epochDay(g.y, g.M, g.d), th = civil(e + 4 - isoDay(g)); return [th.$y, Math.floor((epochDay(th.$y, th.$m, th.$d) - epochDay(th.$y, 1, 1)) / 7) + 1]; }
  constants(ChronoField, Object.keys(FIELDS), Object.keys(FIELDS).map(function(n){ return n === 'AMPM_OF_DAY' ? 'AmPmOfDay' : n.toLowerCase().replace(/(^|_)(.)/g, function(x, a, b){ return b.toUpperCase(); }).replace('Ampm', 'AmPm'); }));
  var F = ChronoField, IsoFields = { QUARTER_OF_YEAR: F.QUARTER_OF_YEAR, DAY_OF_QUARTER: F.DAY_OF_QUARTER, WEEK_OF_WEEK_BASED_YEAR: F.WEEK_OF_WEEK_BASED_YEAR, WEEK_BASED_YEAR: F.WEEK_BASED_YEAR };

  // ---- What every date and time shares
  class Temporal {
    get(f){ var v = FIELDS[f.$n](this.$g()); if (v === undefined || v !== v) raise('UnsupportedTemporalTypeException', 'Unsupported field: ' + f); return v; } getLong(f){ return this.get(f); }
    getAt(f){ return isArr(f) ? f.map(this.get, this) : this.get(f); }
    isSupported(x){ if (x instanceof ChronoUnit) { try { this.$plus(0, x); return true; } catch (e) { return false; } } var v = FIELDS[x.$n](this.$g()); return v !== undefined && v === v; }
    plus(n, u){ return n !== null && typeof n === 'object' ? n.addTo(this) : this.$plus(n, u || this.$u); }
    minus(n, u){ if (n !== null && typeof n === 'object') return n instanceof LocalDate ? n.until(this, U.DAYS) : n.negated().addTo(this); return this.$plus(-n, u || this.$u); }
    next(){ return this.plus(1); } previous(){ return this.plus(-1); }
    with(f, v){ if (typeof f === 'function') return D.bgdk(this, 'with', [f]); if (v === undefined) return f.adjustInto(this); return this.$with(f.$n, v); }
    $with(n, v){ var g = this.$g(), c = FIELDS[n](g); if (c === undefined || c !== c) raise('UnsupportedTemporalTypeException', 'Unsupported field: ' + F[n]);
      switch (n) { case 'YEAR': case 'YEAR_OF_ERA': return this.withYear(v); case 'MONTH_OF_YEAR': return this.withMonth(v); case 'DAY_OF_MONTH': return this.withDayOfMonth(v); case 'DAY_OF_YEAR': return this.withDayOfYear(v);
        case 'HOUR_OF_DAY': return this.withHour(v); case 'MINUTE_OF_HOUR': return this.withMinute(v); case 'SECOND_OF_MINUTE': return this.withSecond(v); case 'NANO_OF_SECOND': return this.withNano(v); case 'MILLI_OF_SECOND': return this.withNano(v * 1e6);
        case 'MINUTE_OF_DAY': case 'HOUR_OF_AMPM': return this.$plus(v - c, n === 'MINUTE_OF_DAY' ? U.MINUTES : U.HOURS); case 'SECOND_OF_DAY': return this.$plus(v - c, U.SECONDS); case 'QUARTER_OF_YEAR': return this.$plus((v - c) * 3, U.MONTHS); case 'PROLEPTIC_MONTH': return this.$plus(v - c, U.MONTHS);
        case 'WEEK_OF_WEEK_BASED_YEAR': return this.$plus(v - c, U.WEEKS); case 'DAY_OF_WEEK': case 'EPOCH_DAY': case 'DAY_OF_QUARTER': return this.$plus(v - c, U.DAYS); }
      raise('UnsupportedOperationException', 'GroovES cannot set ' + F[n]); }
    isBefore(o){ return this.compareTo(o) < 0; } isAfter(o){ return this.compareTo(o) > 0; } isEqual(o){ return this.compareTo(o) === 0; }
    equals(o){ return o != null && o.constructor === this.constructor && String(this) === String(o); } hashCode(){ return D.hash(String(this)); }
    rightShift(o){ return Duration.between(this, o); }
    format(f){ return formatter(f, this).format(this); }
    upto(to, u, f){ return walk(this, to, u, f, 1); } downto(to, u, f){ return walk(this, to, u, f, -1); }
    query(f){ return f(this); }
    $asDate(){ return LocalDate.now(); } $asTime(){ return LocalTime.MIDNIGHT; }
    toDate(){ return this.$asDate().atTime(this.$asTime()).atZone(ZoneId.systemDefault()).toDate(); } toCalendar(){ return new Calendar(this.toDate()); } }
  function walk(a, to, u, f, step){ if (f === undefined) { f = u; u = a.$u; } if (step * a.compareTo(to) > 0) raise('GroovyRuntimeException', 'The argument (' + to + ') to ' + (step > 0 ? 'upto() cannot be earlier' : 'downto() cannot be later') + ' than the value (' + a + ") it's called on.");
    for (var x = a; step * x.compareTo(to) <= 0; x = x.$plus(step, u)) f(x); return null; }
  function getters(C, part, names){ each(names, function(n){ C.prototype['get' + n] = function(){ return this[part]['get' + n](); }; }); }
  var DATE_GET = 'Year Month MonthValue DayOfMonth DayOfYear DayOfWeek', TIME_GET = 'Hour Minute Second Nano';
  function withers(C, part, names, make){ each(names, function(n){ C.prototype['with' + n] = function(v){ return make(this, this[part]['with' + n](v)); }; }); }
  function counters(C, names){ each(names, function(n){ var u = U[n.toUpperCase()]; C.prototype['plus' + n] = function(k){ return this.$plus(k, u); }; C.prototype['minus' + n] = function(k){ return this.$plus(-k, u); }; }); }
  var DATE_UNITS = 'Days Weeks Months Years', TIME_UNITS = 'Hours Minutes Seconds Nanos';
  function parser(C, iso){ C.parse = function(t, f){ t = String(t); return within(t, function(){ return C.from((f ? formatter(f) : iso()).parse(t)); }); }; }
  function within(t, f){ try { return f(); } catch (e) { if (!D.isa(e, 'DateTimeException') || D.isa(e, 'DateTimeParseException')) throw e; raise('DateTimeParseException', "Text '" + t + "' could not be parsed: " + e.message); } }
  function lacks(C, t){ raise('DateTimeException', 'Unable to obtain ' + C + ' from TemporalAccessor' + (t instanceof Parsed ? '' : ': ' + t)); }
  // now(), now(clock), now(zone)
  function clockOf(x){ return x === undefined ? Clock.systemDefaultZone() : x instanceof Clock ? x : new Clock(null, x); }

  class LocalDate extends Temporal { constructor(y, m, d){ super(); this.$y = y; this.$m = m; this.$d = d; }
    static of(y, m, d){ m = monthNo(m); range('DayOfMonth', 1, '28/31', d); if (d > monthDays(y, m)) raise('DateTimeException', d === 29 ? "Invalid date 'February 29' as '" + y + "' is not a leap year" : "Invalid date '" + Month.of(m) + ' ' + d + "'"); return new LocalDate(y, m, d); }
    static ofEpochDay(n){ return civil(n); } static ofYearDay(y, n){ range('DayOfYear', 1, '365/366', n); if (n === 366 && !leap(y)) raise('DateTimeException', "Invalid date 'DayOfYear 366' as '" + y + "' is not a leap year"); return civil(epochDay(y, 1, 1) + n - 1); }
    static ofInstant(i, z){ return LocalDateTime.ofInstant(i, z).$d; } static now(x){ return LocalDateTime.now(x).$d; }
    static from(t){ if (t instanceof LocalDate) return t; var g = t.$g(); if (g.y === undefined || g.d === undefined) lacks('LocalDate', t); return new LocalDate(g.y, g.M, g.d); }
    $g(){ return { y: this.$y, M: this.$m, d: this.$d }; } $asDate(){ return this; }
    getYear(){ return this.$y; } getMonth(){ return Month.of(this.$m); } getMonthValue(){ return this.$m; } getDayOfMonth(){ return this.$d; } getDayOfYear(){ return this.toEpochDay() - epochDay(this.$y, 1, 1) + 1; } getDayOfWeek(){ return DayOfWeek.of(isoDay(this.$g())); }
    isLeapYear(){ return leap(this.$y); } lengthOfMonth(){ return monthDays(this.$y, this.$m); } lengthOfYear(){ return leap(this.$y) ? 366 : 365; } toEpochDay(){ return epochDay(this.$y, this.$m, this.$d); } toEpochSecond(t, o){ return this.atTime(t).toEpochSecond(o); }
    withYear(y){ return clamp(y, this.$m, this.$d); } withMonth(m){ return clamp(this.$y, monthNo(m), this.$d); } withDayOfMonth(d){ return LocalDate.of(this.$y, this.$m, d); } withDayOfYear(n){ return LocalDate.ofYearDay(this.$y, n); }
    $plus(n, u){ if (u.$days) return n ? civil(this.toEpochDay() + n * u.$days) : this; if (!u.$mon) noUnit(u); var t = this.$y * 12 + this.$m - 1 + n * u.$mon; return clamp(Math.floor(t / 12), mod(t, 12) + 1, this.$d); }
    until(o, u){ o = LocalDate.from(o); if (!u) return Period.between(this, o); if (u.$days) return trunc((o.toEpochDay() - this.toEpochDay()) / u.$days); if (!u.$mon) noUnit(u);
      return trunc(trunc(((o.$y * 12 + o.$m) * 32 + o.$d - (this.$y * 12 + this.$m) * 32 - this.$d) / 32) / u.$mon); }
    datesUntil(o, step){ var a = [], x = this, k = 0; for (; x.isBefore(o); x = step ? this.plus(step.multipliedBy(k)) : x.plus(1)) { a.push(x); k++; } return a; }
    atStartOfDay(z){ var t = new LocalDateTime(this, LocalTime.MIDNIGHT); return z ? t.atZone(z) : t; } atTime(h, m, s, n){ return h instanceof OffsetDateTime ? h : new LocalDateTime(this, h instanceof LocalTime ? h : LocalTime.of(h, m, s, n)); } leftShift(t){ return this.atTime(t); }
    rightShift(o){ return Period.between(this, o); } getDateString(){ return this.toString(); } adjustInto(t){ return t instanceof LocalDate ? this : t.$date(this); }
    compareTo(o){ return this.$y - o.$y || this.$m - o.$m || this.$d - o.$d; } toString(){ return (this.$y > 9999 ? '+' : '') + pad(this.$y, 4) + '-' + pad(this.$m, 2) + '-' + pad(this.$d, 2); } }
  function clamp(y, m, d){ return new LocalDate(y, m, Math.min(d, monthDays(y, m))); }
  LocalDate.prototype.$u = U.DAYS; counters(LocalDate, DATE_UNITS); parser(LocalDate, function(){ return DateTimeFormatter.ISO_LOCAL_DATE; });

  class LocalTime extends Temporal { constructor(h, m, s, n){ super(); this.$h = h; this.$mi = m; this.$s = s; this.$ns = n; }
    static of(h, m, s, n){ return new LocalTime(range('HourOfDay', 0, 23, h), range('MinuteOfHour', 0, 59, m), range('SecondOfMinute', 0, 59, s || 0), range('NanoOfSecond', 0, 999999999, n || 0)); }
    static ofSecondOfDay(s){ return LocalTime.$of(range('SecondOfDay', 0, 86399, s), 0); } static ofNanoOfDay(n){ return LocalTime.$of(Math.floor(n / BIL), n % BIL); } static $of(s, n){ return new LocalTime(Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, n); }
    static now(x){ return LocalDateTime.now(x).$t; } static ofInstant(i, z){ return LocalDateTime.ofInstant(i, z).$t; }
    static from(t){ if (t instanceof LocalTime) return t; var g = t.$g(); if (g.H === undefined) lacks('LocalTime', t); return new LocalTime(g.H, g.m || 0, g.s || 0, g.n || 0); }
    $g(){ return { H: this.$h, m: this.$mi, s: this.$s, n: this.$ns }; } $asTime(){ return this; }
    getHour(){ return this.$h; } getMinute(){ return this.$mi; } getSecond(){ return this.$s; } getNano(){ return this.$ns; } toSecondOfDay(){ return this.$h * 3600 + this.$mi * 60 + this.$s; } toNanoOfDay(){ return this.toSecondOfDay() * BIL + this.$ns; }
    withHour(v){ return LocalTime.of(v, this.$mi, this.$s, this.$ns); } withMinute(v){ return LocalTime.of(this.$h, v, this.$s, this.$ns); } withSecond(v){ return LocalTime.of(this.$h, this.$mi, v, this.$ns); } withNano(v){ return LocalTime.of(this.$h, this.$mi, this.$s, v); }
    $plus(n, u){ if (u.isDateBased()) noUnit(u); return new LocalDateTime(LocalDate.EPOCH, this).$plus(n, u).$t; }
    until(o, u){ o = LocalTime.from(o); if (u.isDateBased()) noUnit(u); return count(o.toSecondOfDay() - this.toSecondOfDay(), o.$ns - this.$ns, u); }
    truncatedTo(u){ if (u === U.DAYS) return LocalTime.MIDNIGHT; if (u.isDateBased()) raise('UnsupportedTemporalTypeException', 'Unit is too large to be used for truncation'); if (u.$per) return this.withNano(this.$ns - this.$ns % (BIL / u.$per)); var s = this.toSecondOfDay(); return LocalTime.$of(s - s % u.$sec, 0); }
    atDate(d){ return new LocalDateTime(d, this); } leftShift(x){ return x instanceof LocalDate ? this.atDate(x) : noOffsetTime(); } atOffset(){ return noOffsetTime(); } getTimeString(){ return this.format(DateTimeFormatter.ISO_LOCAL_TIME); } adjustInto(t){ return t instanceof LocalTime ? this : t.$time(this); }
    compareTo(o){ return sign(this.toNanoOfDay() - o.toNanoOfDay()); }
    toString(){ return pad(this.$h, 2) + ':' + pad(this.$mi, 2) + (this.$s || this.$ns ? ':' + pad(this.$s, 2) + fraction(this.$ns) : ''); } }
  function fraction(n){ return n ? '.' + (n % 1e6 === 0 ? pad(n / 1e6, 3) : n % 1e3 === 0 ? pad(n / 1e3, 6) : pad(n, 9)) : ''; }
  function noOffsetTime(){ raise('UnsupportedOperationException', 'OffsetTime is not in the GroovES runtime'); }
  LocalTime.prototype.$u = U.SECONDS; counters(LocalTime, TIME_UNITS); parser(LocalTime, function(){ return DateTimeFormatter.ISO_LOCAL_TIME; });
  LocalTime.MIDNIGHT = LocalTime.MIN = LocalTime.of(0, 0); LocalTime.NOON = LocalTime.of(12, 0); LocalTime.MAX = LocalTime.of(23, 59, 59, 999999999);
  LocalDate.EPOCH = LocalDate.of(1970, 1, 1); LocalDate.MIN = new LocalDate(-999999999, 1, 1); LocalDate.MAX = new LocalDate(999999999, 12, 31);

  class LocalDateTime extends Temporal { constructor(d, t){ super(); this.$d = d; this.$t = t; }
    static of(y, m, d, h, mi, s, n){ return y instanceof LocalDate ? new LocalDateTime(y, m) : new LocalDateTime(LocalDate.of(y, m, d), LocalTime.of(h, mi, s, n)); }
    static ofEpochSecond(s, n, o){ s += o.$sec; return new LocalDateTime(civil(Math.floor(s / DAY)), LocalTime.$of(mod(s, DAY), n)); } static ofInstant(i, z){ return LocalDateTime.ofEpochSecond(i.$es, i.$en, ZoneId.$of(z).$at(i.$es)); }
    static now(x){ var c = clockOf(x); return LocalDateTime.ofInstant(c.instant(), c.getZone()); } static from(t){ return t instanceof LocalDateTime ? t : t.$l || new LocalDateTime(LocalDate.from(t), LocalTime.from(t)); }
    $g(){ return Object.assign(this.$d.$g(), this.$t.$g()); } $asDate(){ return this.$d; } $asTime(){ return this.$t; } $date(d){ return new LocalDateTime(d, this.$t); } $time(t){ return new LocalDateTime(this.$d, t); }
    toLocalDate(){ return this.$d; } toLocalTime(){ return this.$t; } toEpochSecond(o){ return this.$d.toEpochDay() * DAY + this.$t.toSecondOfDay() - o.$sec; } toInstant(o){ return new Instant(this.toEpochSecond(o), this.$t.$ns); }
    $plus(n, u){ if (u.isDateBased()) return this.$date(this.$d.$plus(n, u)); var a = amount(n, u), ns = this.$t.$ns + a[1], s = this.$d.toEpochDay() * DAY + this.$t.toSecondOfDay() + a[0] + Math.floor(ns / BIL); return LocalDateTime.ofEpochSecond(s, mod(ns, BIL), ZoneOffset.UTC); }
    until(o, u){ o = LocalDateTime.from(o); if (!u.isDateBased()) return count(o.toEpochSecond(ZoneOffset.UTC) - this.toEpochSecond(ZoneOffset.UTC), o.$t.$ns - this.$t.$ns, u);
      var e = o.$d, c = o.$t.compareTo(this.$t); if (c < 0 && e.isAfter(this.$d)) e = e.minus(1); else if (c > 0 && e.isBefore(this.$d)) e = e.plus(1); return this.$d.until(e, u); }
    truncatedTo(u){ return this.$time(this.$t.truncatedTo(u)); } clearTime(){ return this.$time(LocalTime.MIDNIGHT); } atZone(z){ return ZonedDateTime.of(this, z); } atOffset(o){ return OffsetDateTime.of(this, o); } leftShift(z){ return z instanceof ZoneOffset ? this.atOffset(z) : this.atZone(z); }
    getDateString(){ return String(this.$d); } getTimeString(){ return this.$t.getTimeString(); } getDateTimeString(){ return this.format(DateTimeFormatter.ISO_LOCAL_DATE_TIME); }
    compareTo(o){ return this.$d.compareTo(o.$d) || this.$t.compareTo(o.$t); } toString(){ return this.$d + 'T' + this.$t; } }
  LocalDateTime.prototype.$u = U.SECONDS; getters(LocalDateTime, '$d', DATE_GET); getters(LocalDateTime, '$t', TIME_GET); counters(LocalDateTime, DATE_UNITS + ' ' + TIME_UNITS); parser(LocalDateTime, function(){ return DateTimeFormatter.ISO_LOCAL_DATE_TIME; });
  var DATE_WITH = 'Year Month DayOfMonth DayOfYear';
  withers(LocalDateTime, '$d', DATE_WITH, function(t, d){ return t.$date(d); }); withers(LocalDateTime, '$t', TIME_GET, function(t, x){ return t.$time(x); });

  class Instant extends Temporal { constructor(s, n){ super(); this.$es = s; this.$en = n; }
    static ofEpochSecond(s, n){ n = n || 0; return new Instant(s + Math.floor(n / BIL), mod(n, BIL)); } static ofEpochMilli(m){ return new Instant(Math.floor(m / 1000), mod(m, 1000) * 1e6); } static now(c){ return clockOf(c).instant(); }
    static from(t){ if (t instanceof Instant) return t; if (t.toInstant && !(t instanceof LocalDateTime)) return t.toInstant(); var g = t.$g(); if (g.off === undefined || g.y === undefined) lacks('Instant', t); return OffsetDateTime.from(t).toInstant(); } static parse(t){ t = String(t); return within(t, function(){ return Instant.from(DateTimeFormatter.ISO_INSTANT.parse(t)); }); }
    $g(){ return { n: this.$en }; } get(f){ return f === F.INSTANT_SECONDS ? this.$es : super.get(f); } getEpochSecond(){ return this.$es; } getNano(){ return this.$en; } toEpochMilli(){ return this.$es * 1000 + Math.floor(this.$en / 1e6); }
    $utc(){ return LocalDateTime.ofEpochSecond(this.$es, this.$en, ZoneOffset.UTC); }
    $plus(n, u){ if (u.$mon || u === U.WEEKS) noUnit(u); return this.$utc().$plus(n, u).toInstant(ZoneOffset.UTC); } until(o, u){ return this.$utc().until(Instant.from(o).$utc(), u); } truncatedTo(u){ return this.$utc().truncatedTo(u).toInstant(ZoneOffset.UTC); }
    atZone(z){ return ZonedDateTime.ofInstant(this, z); } atOffset(o){ return OffsetDateTime.ofInstant(this, o); } toDate(){ return new Date(this.toEpochMilli()); }
    compareTo(o){ return sign(this.$es - o.$es) || sign(this.$en - o.$en); } toString(){ var l = this.$utc(); return l.$d + 'T' + pad(l.$t.$h, 2) + ':' + pad(l.$t.$mi, 2) + ':' + pad(l.$t.$s, 2) + fraction(this.$en) + 'Z'; } }
  Instant.EPOCH = new Instant(0, 0); Instant.prototype.$u = U.SECONDS; counters(Instant, 'Seconds Millis Nanos');

  // ---- Zones. The rules of a named zone come from the JavaScript engine's Intl.
  class ZoneId { constructor(id){ this.$id = id; }
    static of(id){ var m; if (/^([+-]|Z$)/.test(id)) return ZoneOffset.of(id); if (/^(UTC|GMT|UT)$/.test(id)) return new ZoneId(id); if ((m = /^(UTC|GMT|UT)([+-].*)$/.exec(id))) { var o = ZoneOffset.of(m[2]), z = new ZoneId(m[1] + (o.$sec ? o.$id : '')); z.$fix = o; return z; } var r = new ZoneId(id); if (id !== localZone()) r.$rule(0); return r; }
    static $of(z){ return z instanceof ZoneId ? z : z instanceof TimeZone ? z.toZoneId() : ZoneId.of(z); } static systemDefault(){ var id = localZone(); return id ? new ZoneId(id) : ZoneId.$local; }
    static getAvailableZoneIds(){ return D.asSet(typeof Intl !== 'undefined' && Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['UTC', 'GMT']); }
    getId(){ return this.$id; } getID(){ return this.$id; } normalized(){ return this.$fix || (/^(UTC|GMT|UT)$/.test(this.$id) ? ZoneOffset.UTC : this); } getOffset(i){ return this.$at(i ? i.$es : Math.floor(Date.now() / 1000)); } getRules(){ var z = this; return { getOffset: function(x){ return x instanceof LocalDateTime ? x.atZone(z).$o : z.getOffset(x); }, isDaylightSavings: function(i){ return z.$at(i.$es).$sec !== Math.min(z.$rule(yearStart(i)), z.$rule(yearStart(i) + 181 * DAY)); }, isFixedOffset: function(){ return z.normalized() instanceof ZoneOffset; } }; }
    $at(es){ return this.$fix || ZoneOffset.ofTotalSeconds(this.$rule(es)); }
    // Seconds ahead of UTC at a moment.
    $rule(es){ if (/^(UTC|GMT|UT)$/.test(this.$id)) return 0; if (this === ZoneId.$local || this.$id === localZone()) return -new Date(es * 1000).getTimezoneOffset() * 60;
      if (typeof Intl === 'undefined') raise('ZoneRulesException', 'The zone ' + this.$id + ' needs Intl, which this JavaScript engine does not have');
      if (!this.$f) try { this.$f = zoneFormat(this.$id); } catch (e) { raise('ZoneRulesException', 'Unknown time-zone ID: ' + this.$id); }
      var p = {}; this.$f.formatToParts(new Date(es * 1000)).forEach(function(x){ p[x.type] = +x.value; }); return epochDay(p.year, p.month, p.day) * DAY + p.hour % 24 * 3600 + p.minute * 60 + p.second - Math.floor(es); }
    leftShift(l){ return l.atZone(this); } toTimeZone(){ return new TimeZone(this.$id); } equals(o){ return o instanceof ZoneId && o.$id === this.$id; } hashCode(){ return D.hash(this.$id); } toString(){ return this.$id; } }
  var ZF = {}; function zoneFormat(id){ return ZF[id] || (ZF[id] = new Intl.DateTimeFormat('en-US', { timeZone: id, hourCycle: 'h23', era: undefined, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })); }
  var LOCAL; function localZone(){ if (LOCAL === undefined) LOCAL = typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone || null; return LOCAL; }
  function yearStart(i){ return epochDay(i.$utc().$d.$y, 1, 1) * DAY; }
  ZoneId.$local = new ZoneId(new Date(2001, 0, 1).getTimezoneOffset() || new Date(2001, 6, 1).getTimezoneOffset() ? 'Local' : 'UTC');
  class ZoneOffset extends ZoneId { constructor(s){ super(s ? R.offsetText(s, true, 3) : 'Z'); this.$sec = s; } $at(){ return this; } $rule(){ return this.$sec; }
    static of(t){ var m = /^([+-])(\d\d?)(?::?(\d\d)(?::?(\d\d))?)?$/.exec(t); if (t === 'Z') return ZoneOffset.UTC; if (!m) raise('DateTimeException', 'Invalid ID for ZoneOffset, invalid format: ' + t); return ZoneOffset.ofTotalSeconds((m[1] === '-' ? -1 : 1) * (m[2] * 3600 + (m[3] || 0) * 60 + +(m[4] || 0))); }
    static ofHours(h){ return ZoneOffset.ofTotalSeconds(h * 3600); } static ofHoursMinutes(h, m){ return ZoneOffset.ofTotalSeconds(h * 3600 + m * 60); } static ofTotalSeconds(s){ if (Math.abs(s) > 64800) raise('DateTimeException', 'Zone offset not in valid range: -18:00 to +18:00'); return s === 0 && ZoneOffset.UTC || new ZoneOffset(s); }
    static from(t){ return t.getOffset(); } static systemDefault(){ return ZoneId.systemDefault().getOffset(); } getTotalSeconds(){ return this.$sec; } getHours(){ return trunc(this.$sec / 3600); } getMinutes(){ return trunc(this.$sec / 60) % 60 || 0; } getSeconds(){ return this.$sec % 60 || 0; } normalized(){ return this; } leftShift(l){ return l.atOffset(this); } compareTo(o){ return o.$sec - this.$sec; } }
  ZoneOffset.UTC = new ZoneOffset(0); ZoneOffset.MIN = ZoneOffset.ofHours(-18); ZoneOffset.MAX = ZoneOffset.ofHours(18);

  // OffsetDateTime and ZonedDateTime: a local date-time, its offset, and for the second the zone that decides it.
  class Zoned extends Temporal {
    $g(){ return Object.assign(this.$l.$g(), { off: this.$o.$sec, id: (this.$z || this.$o).$id, at: this.$epoch() * 1000 }); } $epoch(){ return this.$l.toEpochSecond(this.$o); } $asDate(){ return this.$l.$d; } $asTime(){ return this.$l.$t; }
    $date(d){ return this.$re(this.$l.$date(d)); } $time(t){ return this.$re(this.$l.$time(t)); } toDate(){ return this.toInstant().toDate(); }
    toLocalDateTime(){ return this.$l; } toLocalDate(){ return this.$l.$d; } toLocalTime(){ return this.$l.$t; } getOffset(){ return this.$o; } toInstant(){ return new Instant(this.$epoch(), this.$l.$t.$ns); } toEpochSecond(){ return this.$epoch(); }
    $plus(n, u){ return u.isDateBased() ? this.$re(this.$l.$plus(n, u)) : this.constructor.ofInstant(this.toInstant().$plus(n, u), this.$z || this.$o); }
    until(o, u){ o = this.constructor.from(o); return u.isDateBased() ? this.$l.until(this.constructor.ofInstant(o.toInstant(), this.$z || this.$o).$l, u) : this.toInstant().until(o.toInstant(), u); }
    truncatedTo(u){ return this.$re(this.$l.truncatedTo(u)); } clearTime(){ return this.$re(this.$l.clearTime()); } getDateString(){ return this.$l.getDateString(); } getTimeString(){ return this.$l.getTimeString() + this.$o; } getDateTimeString(){ return this.$l.getDateTimeString() + this.$o; }
    isEqual(o){ return this.$epoch() === o.$epoch() && this.$l.$t.$ns === o.$l.$t.$ns; } isBefore(o){ return this.toInstant().isBefore(o.toInstant()); } isAfter(o){ return this.toInstant().isAfter(o.toInstant()); }
    compareTo(o){ return this.toInstant().compareTo(o.toInstant()) || this.$l.compareTo(o.$l) || (this.$z ? D.$r.cmp(this.$z.$id, o.$z.$id) : 0); } }
  getters(Zoned, '$l', DATE_GET + ' ' + TIME_GET); counters(Zoned, DATE_UNITS + ' ' + TIME_UNITS); withers(Zoned, '$l', DATE_WITH + ' ' + TIME_GET, function(t, l){ return t.$re(l); }); Zoned.prototype.$u = U.SECONDS;
  class OffsetDateTime extends Zoned { constructor(l, o){ super(); this.$l = l; this.$o = o; } $re(l){ return new OffsetDateTime(l, this.$o); }
    static of(){ var a = slice(arguments), o = a.pop(); return new OffsetDateTime(a.length === 1 ? a[0] : LocalDateTime.of.apply(null, a), o); } static ofInstant(i, z){ var o = ZoneId.$of(z).$at(i.$es); return new OffsetDateTime(LocalDateTime.ofEpochSecond(i.$es, i.$en, o), o); }
    static now(x){ var c = clockOf(x); return OffsetDateTime.ofInstant(c.instant(), c.getZone()); } static from(t){ if (t instanceof Zoned) return t.toOffsetDateTime(); var g = t.$g(); if (g.off === undefined) lacks('OffsetDateTime', t); return new OffsetDateTime(LocalDateTime.from(t), ZoneOffset.ofTotalSeconds(g.off)); }
    withOffsetSameInstant(o){ return OffsetDateTime.ofInstant(this.toInstant(), o); } withOffsetSameLocal(o){ return new OffsetDateTime(this.$l, o); } atZoneSameInstant(z){ return this.toInstant().atZone(z); } toZonedDateTime(){ return new ZonedDateTime(this.$l, this.$o, this.$o); } toOffsetDateTime(){ return this; }
    toString(){ return String(this.$l) + this.$o; } }
  parser(OffsetDateTime, function(){ return DateTimeFormatter.ISO_OFFSET_DATE_TIME; });
  class ZonedDateTime extends Zoned { constructor(l, o, z){ super(); this.$l = l; this.$o = o; this.$z = z; } $re(l){ return ZonedDateTime.ofLocal(l, this.$z, this.$o); }
    static of(){ var a = slice(arguments), z = a.pop(); return ZonedDateTime.ofLocal(a.length === 1 ? a[0] : a.length === 2 ? new LocalDateTime(a[0], a[1]) : LocalDateTime.of.apply(null, a), z); } static ofInstant(i, z){ z = ZoneId.$of(z); var o = z.$at(i.$es); return new ZonedDateTime(LocalDateTime.ofEpochSecond(i.$es, i.$en, o), o, z); }
    // A local time that occurs twice takes the preferred offset, or the earlier one; one that is skipped moves on by the gap.
    static ofLocal(l, z, prefer){ z = ZoneId.$of(z); var w = l.toEpochSecond(ZoneOffset.UTC), a = z.$at(w - DAY), b = z.$at(w + DAY), fa = z.$at(w - a.$sec).$sec === a.$sec, fb = z.$at(w - b.$sec).$sec === b.$sec;
      if (fa && fb) return new ZonedDateTime(l, prefer && prefer.$sec === b.$sec ? b : a, z); if (fa || fb) return new ZonedDateTime(l, fa ? a : b, z); return new ZonedDateTime(l.$plus(b.$sec - a.$sec, U.SECONDS), b, z); }
    static now(x){ var c = clockOf(x); return ZonedDateTime.ofInstant(c.instant(), c.getZone()); } static from(t){ if (t instanceof ZonedDateTime) return t; if (t instanceof OffsetDateTime) return t.toZonedDateTime(); var g = t.$g(); if (g.off === undefined && g.id === undefined) lacks('ZonedDateTime', t);
      var z = g.id && g.id !== 'Z' ? ZoneId.of(g.id) : ZoneOffset.ofTotalSeconds(g.off || 0), l = LocalDateTime.from(t); return g.off !== undefined && z !== ZoneOffset.UTC && !/^(UTC|GMT|UT)$/.test(z.$id) ? ZonedDateTime.ofInstant(l.toInstant(ZoneOffset.ofTotalSeconds(g.off)), z) : ZonedDateTime.ofLocal(l, z); }
    getZone(){ return this.$z; } withZoneSameInstant(z){ return ZonedDateTime.ofInstant(this.toInstant(), z); } withZoneSameLocal(z){ return ZonedDateTime.ofLocal(this.$l, z, this.$o); } withFixedOffsetZone(){ return new ZonedDateTime(this.$l, this.$o, this.$o); } toOffsetDateTime(){ return new OffsetDateTime(this.$l, this.$o); } toCalendar(){ return new Calendar(this); }
    withEarlierOffsetAtOverlap(){ return ZonedDateTime.ofLocal(this.$l, this.$z); } withLaterOffsetAtOverlap(){ var l = ZonedDateTime.ofLocal(this.$l, this.$z, this.$z.$at(this.$l.toEpochSecond(ZoneOffset.UTC) + DAY)); return l; }
    toString(){ return String(this.$l) + this.$o + (this.$z instanceof ZoneOffset ? '' : '[' + this.$z + ']'); } }
  parser(ZonedDateTime, function(){ return DateTimeFormatter.ISO_ZONED_DATE_TIME; });

  // ---- Parts of a date
  class Year extends Temporal { constructor(y){ super(); this.$yr = y; } static of(y){ return new Year(y); } static now(x){ return new Year(LocalDate.now(x).$y); } static isLeap(y){ return leap(y); } static from(t){ return t instanceof Year ? t : new Year(t.$g().y); }
    $g(){ return { y: this.$yr }; } getValue(){ return this.$yr; } isLeap(){ return leap(this.$yr); } length(){ return leap(this.$yr) ? 366 : 365; } atDay(n){ return LocalDate.ofYearDay(this.$yr, n); } atMonth(m){ return YearMonth.of(this.$yr, m); } atMonthDay(x){ return x.atYear(this.$yr); }
    $plus(n, u){ if (!u.$mon || u === U.MONTHS) noUnit(u); return new Year(this.$yr + n * u.$mon / 12); } until(o, u){ return trunc((Year.from(o).$yr - this.$yr) * 12 / u.$mon); } rightShift(o){ return Period.ofYears(o.$yr - this.$yr); } leftShift(x){ return x instanceof MonthDay ? this.atMonthDay(x) : this.atMonth(x); }
    getEra(){ return this.$yr > 0 ? 1 : 0; } getYearOfEra(){ return this.$yr > 0 ? this.$yr : 1 - this.$yr; } compareTo(o){ return this.$yr - o.$yr; } toString(){ return String(this.$yr); } }
  Year.prototype.$u = U.YEARS; counters(Year, 'Years'); parser(Year, function(){ return iso('u'); });
  class YearMonth extends Temporal { constructor(y, m){ super(); this.$yr = y; this.$mo = m; } static of(y, m){ return new YearMonth(y, monthNo(m)); } static now(x){ return YearMonth.from(LocalDate.now(x)); } static from(t){ if (t instanceof YearMonth) return t; var g = t.$g(); if (g.y === undefined || g.M === undefined) lacks('YearMonth', t); return new YearMonth(g.y, g.M); }
    $g(){ return { y: this.$yr, M: this.$mo }; } getYear(){ return this.$yr; } getMonth(){ return Month.of(this.$mo); } getMonthValue(){ return this.$mo; } lengthOfMonth(){ return monthDays(this.$yr, this.$mo); } lengthOfYear(){ return leap(this.$yr) ? 366 : 365; } isLeapYear(){ return leap(this.$yr); } isValidDay(d){ return d >= 1 && d <= this.lengthOfMonth(); }
    atDay(d){ return LocalDate.of(this.$yr, this.$mo, d); } atEndOfMonth(){ return this.atDay(this.lengthOfMonth()); } withYear(y){ return new YearMonth(y, this.$mo); } withMonth(m){ return YearMonth.of(this.$yr, m); } leftShift(d){ return this.atDay(d); } rightShift(o){ return Period.between(this.atDay(1), o.atDay(1)); }
    $plus(n, u){ if (!u.$mon) noUnit(u); return YearMonth.from(this.atDay(1).$plus(n, u)); } until(o, u){ return this.atDay(1).until(YearMonth.from(o).atDay(1), u); } compareTo(o){ return this.$yr - o.$yr || this.$mo - o.$mo; } toString(){ return pad(this.$yr, 4) + '-' + pad(this.$mo, 2); } }
  YearMonth.prototype.$u = U.MONTHS; counters(YearMonth, 'Months Years'); parser(YearMonth, function(){ return iso('uuuu-MM'); });
  class MonthDay extends Temporal { constructor(m, d){ super(); this.$mo = m; this.$day = d; } static of(m, d){ m = monthNo(m); if (range('DayOfMonth', 1, '28/31', d) > monthDays(2000, m)) raise('DateTimeException', 'Illegal value for DayOfMonth field, value ' + d + ' is not valid for month ' + Month.of(m)); return new MonthDay(m, d); } static now(x){ return MonthDay.from(LocalDate.now(x)); } static from(t){ if (t instanceof MonthDay) return t; var g = t.$g(); if (g.M === undefined || g.d === undefined) lacks('MonthDay', t); return MonthDay.of(g.M, g.d); }
    $g(){ return { M: this.$mo, d: this.$day }; } getMonth(){ return Month.of(this.$mo); } getMonthValue(){ return this.$mo; } getDayOfMonth(){ return this.$day; } atYear(y){ return clamp(y, this.$mo, this.$day); } isValidYear(y){ return this.$day <= monthDays(y, this.$mo); } withMonth(m){ m = monthNo(m); return new MonthDay(m, Math.min(this.$day, monthDays(2000, m))); } withDayOfMonth(d){ return MonthDay.of(this.$mo, d); } leftShift(y){ return this.atYear(y instanceof Year ? y.$yr : y); }
    compareTo(o){ return this.$mo - o.$mo || this.$day - o.$day; } toString(){ return '--' + pad(this.$mo, 2) + '-' + pad(this.$day, 2); } }
  parser(MonthDay, function(){ return iso('--MM-dd'); });

  // ---- Amounts
  class TemporalAmount { next(){ return this.plus(1); } previous(){ return this.minus(1); } negative(){ return this.negated(); } positive(){ return this; } multiply(n){ return this.multipliedBy(n); } negated(){ return this.multipliedBy(-1); } isNonnegative(){ return !this.isNegative(); } isPositive(){ return !this.isNegative() && !this.isZero(); } isNonpositive(){ return !this.isPositive(); }
    getAt(u){ return this.get(u); } subtractFrom(t){ return this.negated().addTo(t); } equals(o){ return o != null && o.constructor === this.constructor && String(this) === String(o); } hashCode(){ return D.hash(String(this)); } }
  class Duration extends TemporalAmount { constructor(s, n){ super(); this.$ds = s; this.$dn = n; }
    static $of(s, n){ return new Duration(s + Math.floor(n / BIL) || 0, mod(n, BIL)); } static of(n, u){ var a = amount(n, u); return Duration.$of(a[0], a[1]); } static ofSeconds(s, n){ return Duration.$of(s, n || 0); } static from(d){ return d; }
    static between(a, b){ if (a instanceof LocalTime) { b = LocalTime.from(b); return Duration.$of(b.toSecondOfDay() - a.toSecondOfDay(), b.$ns - a.$ns); } if (a instanceof LocalDateTime) { b = LocalDateTime.from(b); a = a.toInstant(ZoneOffset.UTC); b = b.toInstant(ZoneOffset.UTC); } else if (a instanceof LocalDate) noUnit(U.SECONDS); else { a = Instant.from(a); b = Instant.from(b); } return Duration.$of(b.$es - a.$es, b.$en - a.$en); }
    static parse(t){ var m = /^([-+]?)P(?:([-+]?\d+)D)?(T(?:([-+]?\d+)H)?(?:([-+]?\d+)M)?(?:([-+]?\d+)(?:[.,](\d{0,9}))?S)?)?$/i.exec(t); if (!m || m[3] === 'T' || !(m[2] || m[3])) raise('DateTimeParseException', 'Text cannot be parsed to a Duration');
      var f = m[7] ? parseInt((m[7] + '00000000').slice(0, 9), 10) : 0, r = Duration.$of((+m[2] || 0) * DAY + (+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0), m[6] && m[6].charAt(0) === '-' ? -f : f); return m[1] === '-' ? r.negated() : r; }
    getSeconds(){ return this.$ds; } getNano(){ return this.$dn; } toDays(){ return trunc(this.$ds / DAY); } toHours(){ return trunc(this.$ds / 3600); } toMinutes(){ return trunc(this.$ds / 60); } toSeconds(){ return this.$ds; } toMillis(){ var neg = this.$ds < 0; return (this.$ds + (neg ? 1 : 0)) * 1000 + trunc((this.$dn - (neg ? BIL : 0)) / 1e6) || 0; } toNanos(){ return this.$ds * BIL + this.$dn; }
    toDaysPart(){ return this.toDays(); } toHoursPart(){ return this.toHours() % 24 || 0; } toMinutesPart(){ return this.toMinutes() % 60 || 0; } toSecondsPart(){ return this.$ds % 60 || 0; } toMillisPart(){ return Math.floor(this.$dn / 1e6); } toNanosPart(){ return this.$dn; }
    get(u){ return u === U.SECONDS ? this.$ds : u === U.NANOS ? this.$dn : noUnit(u); } isZero(){ return !this.$ds && !this.$dn; } isNegative(){ return this.$ds < 0; } abs(){ return this.isNegative() ? this.negated() : this; } withSeconds(s){ return new Duration(s, this.$dn); } withNanos(n){ return new Duration(this.$ds, n); }
    plus(x, u){ if (x instanceof Duration) return Duration.$of(this.$ds + x.$ds, this.$dn + x.$dn); var a = amount(x, u || U.SECONDS); return Duration.$of(this.$ds + a[0], this.$dn + a[1]); } minus(x, u){ return x instanceof Duration ? this.plus(x.negated()) : this.plus(-x, u); }
    multipliedBy(n){ var s = this.$ds * n, w = Math.floor(s); return Duration.$of(w, Math.round((s - w) * BIL) + this.$dn * n); } dividedBy(n){ if (n instanceof Duration) return trunc((this.$ds * BIL + this.$dn) / (n.$ds * BIL + n.$dn)); if (!n) raise('ArithmeticException', 'Cannot divide by zero'); var neg = this.$ds < 0 && this.$dn > 0, a = this.$ds + (neg ? 1 : 0), b = this.$dn - (neg ? BIL : 0), q = trunc(a / n); return Duration.$of(q, trunc(((a - q * n) * BIL + b) / n)); } div(n){ return this.dividedBy(n); }
    truncatedTo(u){ if (u.$per) return new Duration(this.$ds, this.$dn - this.$dn % (BIL / u.$per)); var s = u === U.DAYS ? DAY : u.$sec; return new Duration(trunc(count(this.$ds, this.$dn, U.SECONDS) / s) * s, 0); } addTo(t){ return t.$plus(this.$ds, U.SECONDS).$plus(this.$dn, U.NANOS); }
    compareTo(o){ return sign(this.$ds - o.$ds) || this.$dn - o.$dn; }
    toString(){ if (this.isZero()) return 'PT0S'; var neg = this.$ds < 0 && this.$dn > 0, e = neg ? this.$ds + 1 : this.$ds, h = trunc(e / 3600), m = trunc(e % 3600 / 60), s = e % 60 || 0, r = 'PT' + (h ? h + 'H' : '') + (m ? m + 'M' : ''); if (!s && !this.$dn && r.length > 2) return r;
      return r + (neg && !s ? '-0' : s) + (this.$dn ? '.' + pad(neg ? BIL - this.$dn : this.$dn, 9).replace(/0+$/, '') : '') + 'S'; } }
  each('Days Hours Minutes Seconds Millis Nanos', function(n){ var u = U[n.toUpperCase()]; if (n !== 'Seconds') Duration['of' + n] = function(k){ return Duration.of(k, u); }; Duration.prototype['plus' + n] = function(k){ return this.plus(k, u); }; Duration.prototype['minus' + n] = function(k){ return this.plus(-k, u); }; });
  Duration.ZERO = new Duration(0, 0);
  class Period extends TemporalAmount { constructor(y, m, d){ super(); this.$py = y || 0; this.$pm = m || 0; this.$pd = d || 0; }
    static of(y, m, d){ return new Period(y, m, d); } static ofYears(n){ return new Period(n); } static ofMonths(n){ return new Period(0, n); } static ofWeeks(n){ return new Period(0, 0, n * 7); } static ofDays(n){ return new Period(0, 0, n); } static from(p){ return p; }
    static between(a, b){ if (!(a instanceof LocalDate)) return a.rightShift(b); var t = (b.$y - a.$y) * 12 + b.$m - a.$m, d = b.$d - a.$d; if (t > 0 && d < 0) { t--; d = b.toEpochDay() - a.plusMonths(t).toEpochDay(); } else if (t < 0 && d > 0) { t++; d -= b.lengthOfMonth(); } return new Period(trunc(t / 12), t % 12, d); }
    static parse(t){ var m = /^([-+]?)P(?:([-+]?\d+)Y)?(?:([-+]?\d+)M)?(?:([-+]?\d+)W)?(?:([-+]?\d+)D)?$/i.exec(t); if (!m || !(m[2] || m[3] || m[4] || m[5])) raise('DateTimeParseException', 'Text cannot be parsed to a Period'); return new Period(+m[2], +m[3], (+m[4] || 0) * 7 + (+m[5] || 0)).multipliedBy(m[1] === '-' ? -1 : 1); }
    getYears(){ return this.$py; } getMonths(){ return this.$pm; } getDays(){ return this.$pd; } get(u){ return u === U.YEARS ? this.$py : u === U.MONTHS ? this.$pm : u === U.DAYS ? this.$pd : noUnit(u); } toTotalMonths(){ return this.$py * 12 + this.$pm; } normalized(){ var t = this.toTotalMonths(); return new Period(trunc(t / 12), t % 12, this.$pd); }
    isZero(){ return !this.$py && !this.$pm && !this.$pd; } isNegative(){ return this.$py < 0 || this.$pm < 0 || this.$pd < 0; } withYears(n){ return new Period(n, this.$pm, this.$pd); } withMonths(n){ return new Period(this.$py, n, this.$pd); } withDays(n){ return new Period(this.$py, this.$pm, n); }
    plus(x){ return x instanceof Period ? new Period(this.$py + x.$py, this.$pm + x.$pm, this.$pd + x.$pd) : this.plusDays(x); } minus(x){ return this.plus(x instanceof Period ? x.negated() : -x); } multipliedBy(n){ return new Period(this.$py * n, this.$pm * n, this.$pd * n); }
    plusYears(n){ return this.withYears(this.$py + n); } plusMonths(n){ return this.withMonths(this.$pm + n); } plusDays(n){ return this.withDays(this.$pd + n); } minusYears(n){ return this.plusYears(-n); } minusMonths(n){ return this.plusMonths(-n); } minusDays(n){ return this.plusDays(-n); }
    addTo(t){ var m = this.toTotalMonths(); if (m) t = t.$plus(m, U.MONTHS); return this.$pd ? t.$plus(this.$pd, U.DAYS) : t; } toString(){ return this.isZero() ? 'P0D' : 'P' + (this.$py ? this.$py + 'Y' : '') + (this.$pm ? this.$pm + 'M' : '') + (this.$pd ? this.$pd + 'D' : ''); } }
  Period.ZERO = new Period(0, 0, 0);

  // ---- Formatting and parsing text
  class Parsed extends Temporal { constructor(g){ super(); this.$f = g; } $g(){ return this.$f; } toString(){ return '{}'; } }
  class DateTimeFormatter { constructor(p, o){ this.$p = p; Object.assign(this, o); }
    static ofPattern(p, l){ english(l); return new DateTimeFormatter(R.datePattern(p, true)); }
    static ofLocalizedDate(s){ return DateTimeFormatter.ofPattern(LOCALIZED[s.$i]); } static ofLocalizedTime(s){ return DateTimeFormatter.ofPattern(s === FormatStyle.SHORT ? 'h:mm\u202fa' : 'h:mm:ss\u202fa'); } static ofLocalizedDateTime(a, b){ return DateTimeFormatter.ofPattern(LOCALIZED[a.$i] + (a.$i < 2 ? " 'at' " : ', ') + (b || a === FormatStyle.SHORT ? 'h:mm\u202fa' : 'h:mm:ss\u202fa')); }
    withZone(z){ return new DateTimeFormatter(this.$p, { $zone: ZoneId.$of(z), $strict: this.$strict, $inst: this.$inst }); } getZone(){ return this.$zone || null; } withLocale(l){ english(l); return this; } getLocale(){ return Locale.US; } withResolverStyle(){ return this; }
    format(t){ if (t instanceof Date) raise('IllegalArgumentException', 'A DateTimeFormatter formats java.time values, not a java.util.Date'); if (this.$inst) return String(Instant.from(t)); if (this.$zone && (t instanceof Instant || t instanceof Zoned)) t = Instant.from(t).atZone(this.$zone); return R.dateOut(this.$p, t.$g(), true); }
    parse(t, q){ t = String(t); var g = {}, i = R.dateIn(this.$p, t, 0, g, true), self = this; if (i < 0) raise('DateTimeParseException', "Text '" + t + "' could not be parsed at index " + (-1 - i)); if (i < t.length) raise('DateTimeParseException', "Text '" + t + "' could not be parsed, unparsed text found at index " + i);
      return within(t, function(){ var p = new Parsed(resolve(g, self.$strict)); if (self.$zone && g.off === undefined && g.id === undefined) g.id = self.$zone.$id; return q ? (typeof q === 'function' ? q(p) : q.from(p)) : p; }); } }
  var LOCALIZED = ['EEEE, MMMM d, y', 'MMMM d, y', 'MMM d, y', 'M/d/yy'];
  // Checks what was read. A day past the end of its month becomes the last one, unless the format is strict.
  function resolve(g, strict){ R.hourOf(g); if (g.G === 0 && g.y !== undefined) g.y = 1 - g.y; if (g.M !== undefined) range('MonthOfYear', 1, 12, g.M); if (g.d !== undefined) range('DayOfMonth', 1, '28/31', g.d);
    if (g.H === 24 && !g.m && !g.s && !strict && g.y !== undefined) { g.H = 0; g.$next = 1; } if (g.H !== undefined) { range('HourOfDay', 0, 23, g.H); if (g.h !== undefined) range('ClockHourOfAmPm', 1, 12, g.h); } if (g.m !== undefined) range('MinuteOfHour', 0, 59, g.m); if (g.s !== undefined) range('SecondOfMinute', 0, 59, g.s); if (g.H !== undefined) { g.m = g.m || 0; g.s = g.s || 0; g.n = g.n || 0; }
    var d; if (g.y !== undefined && g.D !== undefined) d = LocalDate.ofYearDay(g.y, g.D); else if (g.y !== undefined && g.M !== undefined && g.d !== undefined) d = strict ? LocalDate.of(g.y, g.M, g.d) : clamp(g.y, g.M, g.d);
    if (d && g.$next) d = d.plus(1); if (d) { Object.assign(g, d.$g()); if (g.E !== undefined && g.E !== isoDay(g) % 7) raise('DateTimeException', 'Conflict found: Field DayOfWeek ' + isoDay(g) + ' differs from DayOfWeek ' + (g.E || 7) + ' derived from ' + d); } return g; }
  function iso(p, o){ var t = typeof p === 'string' ? R.datePattern(p, true) : p; return new DateTimeFormatter(t, Object.assign({ $strict: true }, o)); }
  function formatter(f, t){ if (f instanceof DateTimeFormatter) return f; if (f instanceof FormatStyle) return t instanceof LocalDate ? DateTimeFormatter.ofLocalizedDate(f) : t instanceof LocalTime ? DateTimeFormatter.ofLocalizedTime(f) : DateTimeFormatter.ofLocalizedDateTime(f); return DateTimeFormatter.ofPattern(f); }
  (function(){ var P = function(p){ return R.datePattern(p, true); }, frac = { opt: [{ c: '$F', n: 1 }] }, d = P('uuuu-MM-dd'), t = P('HH:mm').concat({ opt: P(':ss').concat(frac) }), dt = d.concat('T', t), off = P('XXXXX'), id = { opt: ['[', { c: '$V', n: 2 }, ']'] }, C = DateTimeFormatter;
    C.ISO_LOCAL_DATE = iso(d); C.ISO_DATE = iso(d.concat({ opt: off })); C.ISO_OFFSET_DATE = iso(d.concat(off)); C.ISO_LOCAL_TIME = iso(t); C.ISO_TIME = iso(t.concat({ opt: off })); C.ISO_LOCAL_DATE_TIME = iso(dt); C.ISO_OFFSET_DATE_TIME = iso(dt.concat(off)); C.ISO_ZONED_DATE_TIME = iso(dt.concat(off, id)); C.ISO_DATE_TIME = iso(dt.concat({ opt: off.concat(id) }));
    C.ISO_INSTANT = iso(dt.concat(off), { $inst: true }); C.BASIC_ISO_DATE = iso(P('uuuuMMdd').concat({ opt: P('XX') })); C.ISO_ORDINAL_DATE = iso('uuuu-DDD'); C.RFC_1123_DATE_TIME = iso(P('EEE, d MMM uuuu HH:mm:ss ').concat({ c: '$G', n: 1 })); })();

  function adjuster(f){ return { adjustInto: f }; }
  function weekday(name, f){ TemporalAdjusters[name] = function(w){ return adjuster(function(t){ return t.$plus(f(w.getValue() - t.get(F.DAY_OF_WEEK)), U.DAYS); }); }; }
  function onDate(f){ return adjuster(function(t){ return LocalDate.from(f(LocalDate.from(t))).adjustInto(t); }); }
  var TemporalAdjusters = { ofDateAdjuster: onDate, firstDayOfMonth: function(){ return onDate(function(d){ return d.withDayOfMonth(1); }); }, lastDayOfMonth: function(){ return onDate(function(d){ return d.withDayOfMonth(d.lengthOfMonth()); }); }, firstDayOfNextMonth: function(){ return onDate(function(d){ return d.withDayOfMonth(1).plusMonths(1); }); },
    firstDayOfYear: function(){ return onDate(function(d){ return d.withDayOfYear(1); }); }, lastDayOfYear: function(){ return onDate(function(d){ return LocalDate.of(d.$y, 12, 31); }); }, firstDayOfNextYear: function(){ return onDate(function(d){ return LocalDate.of(d.$y + 1, 1, 1); }); },
    dayOfWeekInMonth: function(n, w){ return onDate(function(d){ var e = n < 0 ? d.withDayOfMonth(d.lengthOfMonth()) : n ? d.withDayOfMonth(1) : d.withDayOfMonth(1).minus(1), k = w.getValue() - e.getDayOfWeek().getValue(); return e.plus(n > 0 ? mod(k, 7) + (n - 1) * 7 : -mod(-k, 7) + (n + (n ? 1 : 0)) * 7); }); } };
  TemporalAdjusters.firstInMonth = function(w){ return TemporalAdjusters.dayOfWeekInMonth(1, w); }; TemporalAdjusters.lastInMonth = function(w){ return TemporalAdjusters.dayOfWeekInMonth(-1, w); };
  weekday('next', function(k){ return k <= 0 ? k + 7 : k; }); weekday('nextOrSame', function(k){ return mod(k, 7); }); weekday('previous', function(k){ return k >= 0 ? k - 7 : k; }); weekday('previousOrSame', function(k){ return -mod(-k, 7); });
  DayOfWeek.prototype.adjustInto = function(t){ return t.$with('DAY_OF_WEEK', this.getValue()); }; Month.prototype.adjustInto = function(t){ return t.withMonth(this); }; Year.prototype.adjustInto = function(t){ return t.withYear(this.$yr); };

  class Clock { constructor(i, z){ this.$i = i; this.$zone = ZoneId.$of(z); } static systemUTC(){ return new Clock(null, ZoneOffset.UTC); } static systemDefaultZone(){ return new Clock(null, ZoneId.systemDefault()); } static system(z){ return new Clock(null, z); } static fixed(i, z){ return new Clock(i, z); } static offset(c, d){ var r = new Clock(null, c.$zone); r.instant = function(){ return c.instant().plus(d); }; return r; }
    instant(){ return this.$i || Instant.ofEpochMilli(Date.now()); } millis(){ return this.instant().toEpochMilli(); } getZone(){ return this.$zone; } withZone(z){ return new Clock(this.$i, z); } }

  // ---- java.util: TimeZone, Calendar, and java.text.SimpleDateFormat
  class TimeZone { constructor(z){ this.$zid = z; this.ID = z; } static getTimeZone(id){ if (id instanceof ZoneId) return new TimeZone(id.$id); var t = new TimeZone(id); try { t.toZoneId(); } catch (e) { if (typeof Intl === 'undefined') throw e; t = new TimeZone('GMT'); } return t; } static getDefault(){ return new TimeZone(ZoneId.systemDefault().$id); }
    toZoneId(){ return this.$zone8 || Object.defineProperty(this, '$zone8', { value: this.$zid === 'Local' ? ZoneId.$local : ZoneId.of(this.$zid) }).$zone8; } getID(){ return this.$zid; } getOffset(ms){ return this.toZoneId().$at(Math.floor(ms / 1000)).$sec * 1000; } getRawOffset(){ var z = this.toZoneId(), y = epochDay(new Date().getFullYear(), 1, 1) * DAY; return Math.min(z.$at(y).$sec, z.$at(y + 181 * DAY).$sec) * 1000; } inDaylightTime(d){ return this.getOffset(d.getTime()) !== this.getRawOffset(); } toString(){ return this.$zid; } }
  class SimpleDateFormat { constructor(p, l){ english(l); this.$p = p === undefined ? 'M/d/yy, h:mm\u202fa' : String(p); R.datePattern(this.$p); this.$ok = true; } applyPattern(p){ R.datePattern(p); this.$p = p; } toPattern(){ return this.$p; } setTimeZone(z){ this.$tz = z; } getTimeZone(){ return this.$tz || TimeZone.getDefault(); } setLenient(b){ this.$ok = b; } isLenient(){ return this.$ok; }
    format(d){ return D.dfmt(d instanceof Date ? d : new Date(d), this.$p, this.$tz); }
    parse(t){ var d = D.dparse(this.$p, t, this.$tz), g = {}; if (!this.$ok) { R.dateIn(R.datePattern(this.$p), String(t), 0, g); var f = R.dateFields(d, this.$tz); 'yMdHms'.split('').forEach(function(k){ if (g[k] !== undefined && g.off === undefined && g[k] !== f[k]) raise('ParseException', 'Unparseable date: "' + t + '"'); }); } return d; } }
  var CAL = 'ERA YEAR MONTH WEEK_OF_YEAR WEEK_OF_MONTH DATE DAY_OF_YEAR DAY_OF_WEEK DAY_OF_WEEK_IN_MONTH AM_PM HOUR HOUR_OF_DAY MINUTE SECOND MILLISECOND ZONE_OFFSET DST_OFFSET'.split(' ');
  var CALU = { 1: U.YEARS, 2: U.MONTHS, 3: U.WEEKS, 4: U.WEEKS, 5: U.DAYS, 6: U.DAYS, 7: U.DAYS, 8: U.WEEKS, 9: U.HALF_DAYS, 10: U.HOURS, 11: U.HOURS, 12: U.MINUTES, 13: U.SECONDS, 14: U.MILLIS };
  class Calendar { constructor(x){ this.$c = x instanceof ZonedDateTime ? x : new Instant(0, 0).atZone(ZoneId.systemDefault()); if (x instanceof Date) this.setTime(x); }
    static getInstance(z){ return new Calendar(Instant.now().truncatedTo(U.MILLIS).atZone(z instanceof TimeZone ? z.toZoneId() : ZoneId.systemDefault())); }
    getTime(){ return this.$c.toDate(); } setTime(d){ this.setTimeInMillis(d.getTime()); } getTimeInMillis(){ return this.$c.toInstant().toEpochMilli(); } setTimeInMillis(ms){ this.$c = Instant.ofEpochMilli(ms).atZone(this.$c.$z); } getTimeZone(){ return new TimeZone(this.$c.$z.$id); } setTimeZone(z){ this.$c = this.$c.withZoneSameInstant(z.toZoneId()); } toInstant(){ return this.$c.toInstant(); } toZonedDateTime(){ return this.$c; }
    get(f){ var c = this.$c, g = c.$g(); switch (f) { case 0: return g.y > 0 ? 1 : 0; case 1: return g.y; case 2: return g.M - 1; case 5: return g.d; case 6: return c.getDayOfYear(); case 7: return isoDay(g) % 7 + 1; case 8: return Math.ceil(g.d / 7); case 9: return g.H < 12 ? 0 : 1; case 10: return g.H % 12; case 11: return g.H; case 12: return g.m; case 13: return g.s; case 14: return Math.floor(g.n / 1e6);
        case 3: case 4: return +R.dateOut([{ c: f === 3 ? 'w' : 'W', n: 1 }], g); case 15: return this.getTimeZone().getRawOffset(); case 16: return g.off * 1000 - this.getTimeZone().getRawOffset(); } }
    getAt(f){ return isArr(f) ? f.map(this.get, this) : this.get(f); } putAt(f, v){ this.set(f, v); }
    // Every field may be too large or negative: it rolls over into the next.
    set(f, v){ var a = slice(arguments), c = this.$c, g = c.$g(), self = this; if (R.isPlain(f)) { R.entries(f).forEach(function(e){ var k = typeof e.key === 'number' ? e.key : { year: 1, month: 2, date: 5, dayOfMonth: 5, dayOfYear: 6, dayOfWeek: 7, hourOfDay: 11, minute: 12, second: 13 }[e.key]; self.set(k, e.value); }); return null; }
      if (a.length > 2) { g.y = a[0]; g.M = a[1] + 1; g.d = a[2]; if (a.length > 3) { g.H = a[3]; g.m = a[4]; } if (a.length > 5) g.s = a[5]; }
      else switch (f) { case 1: g.y = v; break; case 2: g.M = v + 1; break; case 5: g.d = v; break; case 11: g.H = v; break; case 10: g.H = v + (g.H < 12 ? 0 : 12); break; case 9: g.H = g.H % 12 + 12 * v; break; case 12: g.m = v; break; case 13: g.s = v; break; case 14: g.n = v * 1e6; break; default: g.d += (v - this.get(f)) * (f === 3 || f === 4 || f === 8 ? 7 : 1); }
      this.$c = LocalDate.of(g.y, 1, 1).plusMonths(g.M - 1).plusDays(g.d - 1).atStartOfDay().plusHours(g.H).plusMinutes(g.m).plusSeconds(g.s).plusNanos(g.n).atZone(c.$z); return null; }
    add(f, n){ this.$c = this.$c.$plus(n, CALU[f]); } clear(){ if (arguments.length) this.set(arguments[0], arguments[0] === 5 ? 1 : 0); else this.$c = LocalDate.EPOCH.atStartOfDay(this.$c.$z); } clearTime(){ this.$c = this.$c.clearTime(); return this; }
    getActualMaximum(f){ return f === 5 ? this.$c.$l.$d.lengthOfMonth() : f === 6 ? this.$c.$l.$d.lengthOfYear() : { 2: 11, 7: 7, 9: 1, 10: 11, 11: 23, 12: 59, 13: 59, 14: 999 }[f]; } getActualMinimum(f){ return f === 5 || f === 6 || f === 7 ? 1 : 0; } getFirstDayOfWeek(){ return 1; }
    clone(){ return new Calendar(this.$c); } copyWith(m){ var c = this.clone(); c.set(m); return c; } updated(m){ return this.copyWith(m); } next(){ return this.$days(1); } previous(){ return this.$days(-1); } $days(n){ var c = this.clone(); c.add(5, n); return c; } minus(o){ return o instanceof Calendar ? this.$c.$l.$d.toEpochDay() - o.$c.$l.$d.toEpochDay() : this.$days(-o); } plus(n){ return this.$days(n); }
    format(p){ return D.dfmt(this.getTime(), p, this.getTimeZone()); } before(o){ return this.compareTo(o) < 0; } after(o){ return this.compareTo(o) > 0; } compareTo(o){ return sign(this.getTimeInMillis() - o.getTimeInMillis()); } equals(o){ return o instanceof Calendar && !this.compareTo(o); } hashCode(){ return D.hash(this.getTimeInMillis()); }
    upto(o, f){ for (var c = this; c.compareTo(o) <= 0; c = c.next()) f(c); return null; } downto(o, f){ for (var c = this; c.compareTo(o) >= 0; c = c.previous()) f(c); return null; } toString(){ return 'java.util.GregorianCalendar[time=' + this.getTimeInMillis() + ']'; } }
  CAL.forEach(function(n, i){ Calendar[n] = i; }); Calendar.DAY_OF_MONTH = 5; Calendar.AM = 0; Calendar.PM = 1; R.DAYS.forEach(function(n, i){ Calendar[n.toUpperCase()] = i + 1; }); R.MONTHS.forEach(function(n, i){ Calendar[n.toUpperCase()] = i; });
  class GregorianCalendar extends Calendar { constructor(y, m, d, h, mi, s){ super(); if (y === undefined) this.setTime(new Date()); else this.set(y, m, d, h || 0, mi || 0, s || 0); } isLeapYear(y){ return leap(y); } }
  Object.assign(R.DATE, { getAt: function(o, f){ return new Calendar(o).getAt(f); }, putAt: function(o, f, v){ var c = new Calendar(o); c.set(f, v); o.setTime(c.getTimeInMillis()); return null; }, toCalendar: function(o){ return new Calendar(o); }, toInstant: function(o){ return Instant.ofEpochMilli(o.getTime()); }, getZoneId: function(){ return ZoneId.systemDefault(); }, getZoneOffset: function(o){ return new Calendar(o).$c.$o; } });
  each('LocalDate LocalTime LocalDateTime ZonedDateTime OffsetDateTime Year YearMonth MonthDay Month DayOfWeek', function(n){ var get = function(z){ var C = J[n]; return C.from(n === 'LocalDateTime' ? z.$l : z); }; R.DATE['to' + n] = function(o){ return get(new Calendar(o).$c); }; if (!Calendar.prototype['to' + n]) Calendar.prototype['to' + n] = function(){ return get(this.$c); }; });
  Date.from = Date.from || function(i){ return new Date(i.toEpochMilli()); };

  // ---- groovy.time.TimeCategory: 2.weeks, 3.hours.from.now, date + 1.month
  var SPAN = ['years', 'months', 'days', 'hours', 'minutes', 'seconds', 'millis'], SPANU = [1, 2, 5, 11, 12, 13, 14];
  class TimeDuration { constructor(f, timed){ SPAN.forEach(function(n, i){ this[n] = f[i] || 0; }, this); this.$timed = !!timed; } $f(){ return SPAN.map(function(n){ return this[n]; }, this); }
    // Without hours or smaller parts, .from.now and .ago answer the start of the day.
    $addTo(d, k){ var c = new Calendar(d); this.$f().forEach(function(v, i){ if (v) c.add(SPANU[i], v * k); }); return c.getTime(); } $moment(k){ var d = this.$addTo(new Date(), k); return this.$timed ? d : D.mc(d, 'clearTime', []); } getAgo(){ return this.$moment(-1); } getFrom(){ var t = this; return { get now(){ return t.$moment(1); } }; }
    plus(o){ if (o instanceof Date) return this.$addTo(o, 1); var g = o.$f(); return new TimeDuration(this.$f().map(function(v, i){ return v + g[i]; }), this.$timed || o.$timed); } minus(o){ return this.plus(o.negative()); } negative(){ return new TimeDuration(this.$f().map(function(v){ return -v || 0; }), this.$timed); }
    toMilliseconds(){ return ((((this.years * 365 + this.months * 30 + this.days) * 24 + this.hours) * 60 + this.minutes) * 60 + this.seconds) * 1000 + this.millis; } compareTo(o){ return sign(this.toMilliseconds() - o.toMilliseconds()); } equals(o){ return o instanceof TimeDuration && String(this) === String(o); }
    toString(){ var r = [], t = this; SPAN.slice(0, 5).forEach(function(n){ if (t[n]) r.push(t[n] + ' ' + n); }); if (t.seconds || t.millis) { var ms = t.millis % 1000, s = t.seconds + trunc(t.millis / 1000); r.push((s || (ms < 0 ? '-0' : '0')) + '.' + pad(Math.abs(ms), 3) + ' seconds'); } return r.length ? r.join(', ') : '0'; } }
  var TimeCategory = { $m: { minus: ['Date'], plus: ['Date'] }, plus: function(d, x){ return D.plus(d, x); }, minus: function(a, b){ if (b instanceof TimeDuration) return b.$addTo(a, -1); if (!(b instanceof Date)) return R.DATE.next(a) && new Date(new Calendar(a).$days(-b).getTimeInMillis()); var ms = a.getTime() - b.getTime(); return new TimeDuration([0, 0, trunc(ms / 864e5), trunc(ms / 36e5) % 24, trunc(ms / 6e4) % 60, trunc(ms / 1e3) % 60, ms % 1000 || 0], true); } };
  each('year:0 month:1 week:2 day:2 hour:3 minute:4 second:5 millisecond:6', function(x){ x = x.split(':'); var i = +x[1], k = x[0] === 'week' ? 7 : 1, f = function(n){ var a = []; a[i] = n * k; return new TimeDuration(a, i > 2); }; [x[0], x[0] + 's'].forEach(function(n){ n = 'get' + D.capitalize(n); TimeCategory[n] = f; TimeCategory.$m[n] = ['Number']; }); });

  Object.assign(J, { DayOfWeek: DayOfWeek, Month: Month, TextStyle: TextStyle, FormatStyle: FormatStyle, Locale: Locale, ChronoUnit: ChronoUnit, ChronoField: ChronoField, IsoFields: IsoFields, Temporal: Temporal, TemporalAccessor: Temporal, TemporalAmount: TemporalAmount, LocalDate: LocalDate, LocalTime: LocalTime, LocalDateTime: LocalDateTime, Instant: Instant, ZoneId: ZoneId, ZoneOffset: ZoneOffset,
    OffsetDateTime: OffsetDateTime, ZonedDateTime: ZonedDateTime, Year: Year, YearMonth: YearMonth, MonthDay: MonthDay, Duration: Duration, Period: Period, DateTimeFormatter: DateTimeFormatter, TemporalAdjusters: TemporalAdjusters, Clock: Clock, TimeZone: TimeZone, SimpleDateFormat: SimpleDateFormat, Calendar: Calendar, GregorianCalendar: GregorianCalendar, TimeCategory: TimeCategory, TimeDuration: TimeDuration });
})(D$);
