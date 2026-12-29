<?php

namespace Tests\Unit;

use Mau\GioHang;
use PHPUnit\Framework\TestCase;

final class GioHangTest extends TestCase
{
    public function testTinhTongTien(): void
    {
        $gioHang = new GioHang();
        $gioHang->them(100_000, 2);
        $gioHang->them(50_000, 1);
        $this->assertSame(250_000, $gioHang->tongTien());
    }

    public function testKhongNhanSoLuongBangKhong(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        (new GioHang())->them(100_000, 0);
    }
}
