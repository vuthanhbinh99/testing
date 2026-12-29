<?php

namespace Mau;

final class GioHang
{
    /** @var array<int, array{gia: int, soLuong: int}> */
    private array $items = [];

    public function them(int $gia, int $soLuong): void
    {
        if ($soLuong < 1) {
            throw new \InvalidArgumentException('Số lượng phải từ 1 trở lên.');
        }
        $this->items[] = ['gia' => $gia, 'soLuong' => $soLuong];
    }

    public function tongTien(): int
    {
        return array_sum(array_map(fn (array $item) => $item['gia'] * $item['soLuong'], $this->items));
    }
}
