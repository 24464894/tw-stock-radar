// 讀 IEX 的歷史檔（TOPS 1.6，pcap 或 pcap-ng，從標準輸入），把一天的成交整理成每檔一列。
//   gcc -O2 -o tops tops.c;  curl ... | gzip -dc | ./tops > day.tsv
//   ./tops bars.tsv 另外把每 30 分鐘的開高低收寫到 bars.tsv
//   ./tops --head 只讀到開盤前的股票清單就停（前一天的官方收盤價在那裡）
// 規格：IEX TOPS Specification v1.66。只有 IEX 一家的成交，不是全市場。
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { uint64_t id, ts; int64_t px; uint32_t size, sym; uint8_t flags, broken; } Trade;
typedef struct { char name[9]; int64_t poc, open, high, low, close, last_any, off_open, off_close; uint64_t vol, lit, first_ts, last_ts; double amount; uint32_t n, lot; uint8_t flags, luld, dir; } Sym;

static Trade *tr; static size_t ntr, captr;
static Sym sy[1 << 17]; static uint32_t nsy;
static uint32_t table[1 << 17];
static uint64_t bytes, msgs, packets, gaps, next_seq, t_open, t_close, t_system, t_end, breaks_n, dir_bytes;

static uint32_t u16(const uint8_t *p) { return p[0] | p[1] << 8; }
static uint32_t u32(const uint8_t *p) { uint32_t v; memcpy(&v, p, 4); return v; }
static uint64_t u64(const uint8_t *p) { uint64_t v; memcpy(&v, p, 8); return v; }

static uint32_t find(const uint8_t *s) {
  uint64_t k = u64(s); uint32_t h = (uint32_t)((k * 0x9E3779B97F4A7C15ull) >> 47);
  while (table[h]) { if (u64((uint8_t *)sy[table[h] - 1].name) == k) return table[h] - 1; h = (h + 1) & ((1 << 17) - 1); }
  if (nsy >= (1 << 17) - 1) { fprintf(stderr, "too many symbols\n"); exit(2); }
  memcpy(sy[nsy].name, s, 8);
  table[h] = ++nsy; return nsy - 1;
}

static int message(const uint8_t *m, uint32_t n, int head) {
  msgs++;
  switch (m[0]) {
    case 'S': if (n < 10) break;
      if (m[1] == 'S') { t_system = u64(m + 2); dir_bytes = bytes; if (head) return 1; }
      if (m[1] == 'R') t_open = u64(m + 2);
      if (m[1] == 'M') t_close = u64(m + 2);
      if (m[1] == 'C') t_end = u64(m + 2);
      break;
    case 'D': if (n < 31) break; { Sym *s = &sy[find(m + 10)]; s->flags = m[1]; s->lot = u32(m + 18); s->poc = (int64_t)u64(m + 22); s->luld = m[30]; s->dir = 1; } break;
    case 'X': if (n < 26) break; { Sym *s = &sy[find(m + 10)]; if (m[1] == 'Q') s->off_open = (int64_t)u64(m + 18); if (m[1] == 'M') s->off_close = (int64_t)u64(m + 18); } break;
    case 'T': if (n < 38) break;
      if (ntr == captr) { captr = captr ? captr * 2 : 1 << 20; tr = realloc(tr, captr * sizeof *tr); if (!tr) { fprintf(stderr, "out of memory\n"); exit(2); } }
      tr[ntr++] = (Trade){ .flags = m[1], .ts = u64(m + 2), .sym = find(m + 10), .size = u32(m + 18), .px = (int64_t)u64(m + 22), .id = u64(m + 30) };
      break;
    case 'B': if (n < 38) break; { uint64_t id = u64(m + 30); breaks_n++; for (size_t i = ntr; i-- > 0;) if (tr[i].id == id) { tr[i].broken = 1; break; } } break;
  }
  return 0;
}

// 一個網路封包：Ethernet (可能有 VLAN) + IPv4 + UDP + IEX-TP
static int packet(const uint8_t *p, uint32_t n, int head) {
  uint32_t o = 12;
  if (n < 14) return 0;
  while (o + 4 <= n && p[o] == 0x81 && p[o + 1] == 0x00) o += 4;
  if (o + 22 > n || p[o] != 0x08 || p[o + 1] != 0x00) return 0;
  o += 2; o += (p[o] & 15) * 4; o += 8;
  if (o + 40 > n || p[o] != 1 || u16(p + o + 2) != 0x8003) return 0;
  uint32_t len = u16(p + o + 12), cnt = u16(p + o + 14); uint64_t seq = u64(p + o + 24);
  o += 40; packets++;
  if (o + len > n) { fprintf(stderr, "short packet\n"); exit(2); }
  if (cnt) {
    if (next_seq && seq < next_seq) return 0;            // 重送的封包
    if (next_seq && seq > next_seq) gaps += seq - next_seq;
    next_seq = seq + cnt;
  }
  for (uint32_t end = o + len; cnt-- && o + 2 <= end;) { uint32_t l = u16(p + o); o += 2; if (o + l > end) { fprintf(stderr, "bad message\n"); exit(2); } if (l && message(p + o, l, head)) return 1; o += l; }
  return 0;
}

static int get(void *b, size_t n) { size_t r = fread(b, 1, n, stdin); bytes += r; return r == n; }

int main(int argc, char **argv) {
  int head = argc > 1 && !strcmp(argv[1], "--head"), complete = 0; static uint8_t buf[1 << 20], h[28]; uint32_t magic;
  setvbuf(stdin, NULL, _IOFBF, 1 << 22);
  if (!get(&magic, 4)) { fprintf(stderr, "empty input\n"); return 2; }
  if (magic == 0x0A0D0D0A) {
    for (;;) {
      uint32_t type = magic, len;
      if (bytes != 4 && !get(&type, 4)) { complete = 1; break; }
      if (!get(&len, 4) || len < 12 || len - 8 > sizeof buf || !get(buf, len - 8)) break;
      if (type == 6 && len >= 32 && packet(buf + 20, u32(buf + 12), head)) { complete = 1; break; }
    }
  } else if (magic == 0xA1B2C3D4 || magic == 0xA1B23C4D) {
    get(h, 20);
    for (;;) { if (!get(h, 16)) { complete = 1; break; } uint32_t len = u32(h + 8); if (len > sizeof buf || !get(buf, len)) break; if (packet(buf, len, head)) { complete = 1; break; } }
  } else { fprintf(stderr, "not a pcap file: %08x\n", magic); return 2; }

  if (!head) for (size_t i = 0; i < ntr; i++) {
    Trade *t = &tr[i]; Sym *s = &sy[t->sym];
    if (t->broken || t->flags & 0x40 || !t_open || t->ts < t_open) continue;      // 取消的、盤前盤後的不算
    s->n++; s->vol += t->size; s->amount += (double)t->px * t->size; s->last_any = t->px;
    if (t->flags & 0x20) continue;                         // 零股成交不能決定開高低收
    s->lit += t->size;
    if (!s->open) { s->open = s->high = s->low = t->px; s->first_ts = t->ts; }
    if (t->px > s->high) s->high = t->px;
    if (t->px < s->low) s->low = t->px;
    s->close = t->px; s->last_ts = t->ts;
  }
  if (!head && argc > 1 && t_open) {                      // 每 30 分鐘一根，跟日 K 用一樣的規則
    enum { SLOTS = 13 }; const uint64_t W = 1800ull * 1000000000ull;
    typedef struct { int64_t o, h, l, c; uint64_t v; } Bar;
    Bar *b = calloc((size_t)nsy * SLOTS, sizeof *b); FILE *f = fopen(argv[1], "w");
    if (!b || !f) { fprintf(stderr, "cannot write bars\n"); return 2; }
    for (size_t i = 0; i < ntr; i++) {
      Trade *t = &tr[i]; if (t->broken || t->flags & 0x60 || t->ts < t_open) continue;
      uint64_t k = (t->ts - t_open) / W; if (t_close && t->ts >= t_close) k = (t_close - 1 - t_open) / W;   // 收盤競價算在最後一根
      if (k >= SLOTS) k = SLOTS - 1;
      Bar *x = &b[t->sym * (size_t)SLOTS + k];
      if (!x->o) { x->o = x->h = x->l = t->px; }
      if (t->px > x->h) x->h = t->px;
      if (t->px < x->l) x->l = t->px;
      x->c = t->px; x->v += t->size;
    }
    for (uint32_t s = 0; s < nsy; s++) for (int k = 0; k < SLOTS; k++) { Bar *x = &b[s * (size_t)SLOTS + k]; char nm[9]; if (!x->o) continue; memcpy(nm, sy[s].name, 9); for (int q = 7; q >= 0 && nm[q] == ' '; q--) nm[q] = 0;
      fprintf(f, "%s\t%d\t%lld\t%lld\t%lld\t%lld\t%llu\n", nm, k, (long long)x->o, (long long)x->h, (long long)x->l, (long long)x->c, (unsigned long long)x->v); }
    fclose(f); free(b);
  }
  if (!head && (!t_open || !t_close || !t_end)) complete = 0;
  printf("#complete=%d bytes=%llu packets=%llu messages=%llu trades=%zu breaks=%llu gaps=%llu symbols=%u open=%llu close=%llu system=%llu dir_bytes=%llu\n", complete, (unsigned long long)bytes, (unsigned long long)packets, (unsigned long long)msgs, ntr, (unsigned long long)breaks_n, (unsigned long long)gaps, nsy, (unsigned long long)t_open, (unsigned long long)t_close, (unsigned long long)t_system, (unsigned long long)dir_bytes);
  puts("symbol\tflags\tlot\tluld\tdir\tpoc\topen\thigh\tlow\tclose\tlast_any\tvolume\tlit\tamount\tn\tfirst_ts\tlast_ts\toff_open\toff_close");
  for (uint32_t i = 0; i < nsy; i++) { Sym *s = &sy[i]; char nm[9]; memcpy(nm, s->name, 9); for (int k = 7; k >= 0 && nm[k] == ' '; k--) nm[k] = 0;
    printf("%s\t%u\t%u\t%u\t%u\t%lld\t%lld\t%lld\t%lld\t%lld\t%lld\t%llu\t%llu\t%.0f\t%u\t%llu\t%llu\t%lld\t%lld\n", nm, s->flags, s->lot, s->luld, s->dir, (long long)s->poc, (long long)s->open, (long long)s->high, (long long)s->low, (long long)s->close, (long long)s->last_any, (unsigned long long)s->vol, (unsigned long long)s->lit, s->amount, s->n, (unsigned long long)s->first_ts, (unsigned long long)s->last_ts, (long long)s->off_open, (long long)s->off_close); }
  return complete ? 0 : 1;
}
