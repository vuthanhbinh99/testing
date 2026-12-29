<?php

namespace Shop;

final class Cart
{
    /** @var array<int, array{price: int, quantity: int}> */
    private array $items = [];

    public function add(int $price, int $quantity): void
    {
        if ($quantity < 1) {
            throw new \InvalidArgumentException('Số lượng phải từ 1 trở lên.');
        }
        $this->items[] = ['price' => $price, 'quantity' => $quantity];
    }

    public function total(): int
    {
        return array_sum(array_map(fn (array $item) => $item['price'] * $item['quantity'], $this->items));
    }
}
