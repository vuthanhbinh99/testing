<?php

namespace Shop;

final class Checkout
{
    public function __construct(private \PDO $db)
    {
    }

    public function save(Cart $cart): int
    {
        $this->db->prepare('INSERT INTO orders (total) VALUES (?)')->execute([$cart->total()]);
        return (int) $this->db->lastInsertId();
    }
}
