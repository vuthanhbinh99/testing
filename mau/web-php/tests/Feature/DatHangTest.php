<?php

namespace Tests\Feature;

use Mau\DatHang;
use Mau\GioHang;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use PHPUnit\Framework\TestCase;

#[RequiresPhpExtension('pdo_sqlite')]
final class DatHangTest extends TestCase
{
    public function testLuuDonHangVaoCoSoDuLieu(): void
    {
        $db = new \PDO('sqlite::memory:');
        $db->exec('CREATE TABLE don_hang (id INTEGER PRIMARY KEY, tong_tien INTEGER)');
        $gioHang = new GioHang();
        $gioHang->them(100_000, 3);

        $id = (new DatHang($db))->luu($gioHang);

        $this->assertSame(300_000, (int) $db->query("SELECT tong_tien FROM don_hang WHERE id = $id")->fetchColumn());
    }
}
