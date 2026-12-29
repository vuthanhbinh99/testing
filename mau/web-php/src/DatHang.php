<?php

namespace Mau;

final class DatHang
{
    public function __construct(private \PDO $db)
    {
    }

    public function luu(GioHang $gioHang): int
    {
        $this->db->prepare('INSERT INTO don_hang (tong_tien) VALUES (?)')->execute([$gioHang->tongTien()]);
        return (int) $this->db->lastInsertId();
    }
}
